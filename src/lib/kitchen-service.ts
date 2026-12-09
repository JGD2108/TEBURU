import type { PoolClient } from 'pg';
import type { StaffSession } from '@/lib/auth';
import {
  assertServiceActor, assertSessionCanChange, isServiceId, isServiceQuantity, isServiceVersion,
  lockDeliverySessions, lockServiceOrder, readServiceReceipt, recordServiceEvent, ServiceError,
  serviceItemColumns, writeServiceReceipt, type ServiceItem,
} from '@/lib/deliveries';
import { cancelServiceItem } from '@/lib/service-cancellation';
import { readServiceWaitClock } from '@/lib/service-wait-clock';
import { saveServiceWaits } from '@/lib/service-waits';

const priorities = ['normal', 'high', 'urgent'] as const;
type KitchenPriority = (typeof priorities)[number];

type KitchenChange =
  | { status: 'preparing' }
  | { status: 'ready'; quantity?: number }
  | { status: 'cancelled'; reason: string; quantity?: number }
  | { priority: KitchenPriority };

type KitchenTarget = { item_id: string; session_id: string; version: number };

export function parseKitchenTarget(value: unknown): KitchenTarget | null {
  if (!value || typeof value !== 'object') return null;
  const { item_id, session_id, version } = value as Partial<KitchenTarget>;
  if (!isServiceId(item_id) || !isServiceId(session_id) || !isServiceVersion(version)) return null;
  return { item_id: item_id.toLowerCase(), session_id: session_id.toLowerCase(), version };
}

export function parseKitchenChange(value: Record<string, unknown>): KitchenChange | null {
  const { status, priority, quantity, reason } = value;
  if (status === undefined && typeof priority === 'string' && quantity === undefined && priorities.some((p) => p === priority)) {
    return { priority: priority as KitchenPriority };
  }
  if (priority !== undefined) return null;
  if (status === 'ready' && (quantity === undefined || isServiceQuantity(quantity))) return { status, quantity };
  if (status === 'cancelled' && (quantity === undefined || isServiceQuantity(quantity)) &&
      typeof reason === 'string' && reason.trim().length >= 3) return { status, reason: reason.trim(), quantity };
  if (quantity !== undefined) return null;
  if (status === 'preparing') return { status };
  return null;
}

async function changeKitchenItem(client: PoolClient, staff: StaffSession, current: ServiceItem, change: KitchenChange, operationId: string, bulk: boolean, occurredAt: Date) {
  if ('status' in change && change.status === 'cancelled') {
    return cancelServiceItem(client, staff, current, change.quantity ?? current.pending_quantity, change.reason, operationId, occurredAt);
  }

  let status = current.kitchen_status;
  let priority = current.priority;
  let ready = current.ready_quantity;
  let eventType = 'item_status_changed';
  const metadata: Record<string, unknown> = { operation_id: operationId, ...(bulk && { bulk: true }) };

  if ('priority' in change) {
    priority = change.priority;
    eventType = 'item_priority_changed';
  } else if (change.status === 'preparing' && status === 'pending') {
    status = 'preparing';
  } else if (change.status === 'ready' && status === 'preparing') {
    const quantity = change.quantity ?? current.preparing_quantity;
    if (quantity > current.preparing_quantity || quantity === 0) {
      throw new ServiceError(409, 'La cantidad supera las unidades en preparación');
    }
    ready += quantity;
    if (quantity === current.preparing_quantity) status = 'ready';
    eventType = 'item_ready_quantity_added';
    metadata.quantity = quantity;
  } else {
    throw new ServiceError(409, 'El platillo ya cambió. Actualiza cocina');
  }

  const { rows: [item] } = await client.query<ServiceItem>(
    `UPDATE order_items oi
     SET kitchen_status = $1, priority = $2, ready_quantity = $3,
         started_at = CASE WHEN $1 = 'preparing' THEN COALESCE(started_at, statement_timestamp()) ELSE started_at END,
         ready_at = CASE WHEN $3 > 0 THEN COALESCE(ready_at, statement_timestamp()) ELSE ready_at END,
         version = version + 1
     WHERE oi.id = $4 AND oi.restaurant_id = $5
     RETURNING ${serviceItemColumns}`,
    [status, priority, ready, current.id, staff.restaurantId],
  );
  await recordServiceEvent(client, staff, {
    item, eventType, metadata, occurredAt,
    fromStatus: 'priority' in change ? current.priority : current.kitchen_status,
    toStatus: 'priority' in change ? item.priority : item.kitchen_status,
  });
  return item;
}

export async function updateKitchenItems(client: PoolClient, staff: StaffSession, targets: KitchenTarget[], change: KitchenChange, operationId: string, bulk = false) {
  if (staff.role !== 'admin' && staff.role !== 'kitchen') {
    throw new ServiceError(403, 'No tienes permiso para esta operación');
  }
  await assertServiceActor(client, staff);
  const sorted = [...targets].sort((a, b) => a.item_id.localeCompare(b.item_id));
  const sessionIds = [...new Set(sorted.map((target) => target.session_id))];
  const sessions = await lockDeliverySessions(client, staff.restaurantId, sessionIds);
  if (sessions.size !== sessionIds.length) throw new ServiceError(409, 'No se encontró la sesión del platillo');
  const key = {
    sessionId: sorted[0].session_id, targetId: sorted[0].item_id, operationId,
    action: bulk ? 'kds_batch' : 'kds_item', request: { targets: sorted, change },
  };
  const receipt = await readServiceReceipt(client, staff, key);
  if (receipt) return receipt;

  for (const session of sessions.values()) assertSessionCanChange(session);
  const { rows: orderIds } = await client.query<{ order_id: string; session_id: string }>(
    `SELECT DISTINCT oi.order_id, o.session_id
     FROM order_items oi JOIN orders o ON o.id = oi.order_id AND o.restaurant_id = oi.restaurant_id
     WHERE oi.restaurant_id = $1 AND oi.id = ANY($2::uuid[]) AND o.session_id = ANY($3::uuid[])
     ORDER BY oi.order_id`,
    [staff.restaurantId, sorted.map((target) => target.item_id), sessionIds],
  );
  const orders = new Map<string, Awaited<ReturnType<typeof lockServiceOrder>> & { sessionId: string }>();
  const linesById = new Map<string, ServiceItem>();
  for (const { order_id, session_id } of orderIds) {
    const locked = await lockServiceOrder(client, staff.restaurantId, session_id, order_id);
    orders.set(order_id, { ...locked, sessionId: session_id });
    for (const line of locked.lines) linesById.set(line.id, line);
  }
  const currentLines = sorted.map((target) => {
    const line = linesById.get(target.item_id);
    if (!line || orders.get(line.order_id)?.sessionId !== target.session_id) {
      throw new ServiceError(409, 'El platillo no está disponible en esta sesión');
    }
    if (line.version !== target.version || line.pending_quantity === 0) {
      throw new ServiceError(409, 'El platillo ya cambió. Actualiza cocina');
    }
    return line;
  });

  const occurredAt = await readServiceWaitClock(client);
  const items: ServiceItem[] = [];
  for (const line of currentLines) {
    items.push(await changeKitchenItem(client, staff, line, change, operationId, bulk, occurredAt));
  }
  if ('status' in change && (change.status === 'ready' || change.status === 'cancelled')) {
    for (const [id, { order, lines }] of orders) {
      const changes = items.filter((item) => item.order_id === id).map((item) => ({ item }));
      await saveServiceWaits(client, id, order.waits, order.delivery_mode, lines, changes, occurredAt);
    }
  }
  const response = bulk
    ? { success: true, updated: items.length, items }
    : { success: true, version: items[0].version, item: items[0] };
  await writeServiceReceipt(client, staff, key, response);
  return response;
}
