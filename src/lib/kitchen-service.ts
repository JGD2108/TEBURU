import type { PoolClient } from 'pg';
import type { StaffSession } from '@/lib/auth';
import {
  assertServiceActor, assertSessionCanChange, isServiceId, isServiceQuantity, isServiceVersion,
  lockDeliverySessions, lockServiceItem, readServiceReceipt, recordServiceEvent, ServiceError,
  serviceItemColumns, writeServiceReceipt, type ServiceItem,
} from '@/lib/deliveries';
import { cancelServiceItem } from '@/lib/service-cancellation';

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

async function changeKitchenItem(client: PoolClient, staff: StaffSession, target: KitchenTarget, change: KitchenChange, operationId: string, bulk: boolean) {
  const current = await lockServiceItem(client, staff.restaurantId, target.session_id, target.item_id);
  if (current.version !== target.version || current.pending_quantity === 0) {
    throw new ServiceError(409, 'El platillo ya cambió. Actualiza cocina');
  }
  if ('status' in change && change.status === 'cancelled') {
    return cancelServiceItem(client, staff, current, change.quantity ?? current.pending_quantity, change.reason, operationId);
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
    item, eventType, metadata,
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
  const items = [];
  for (const target of sorted) {
    items.push(await changeKitchenItem(client, staff, target, change, operationId, bulk));
  }
  const response = bulk
    ? { success: true, updated: items.length, items }
    : { success: true, version: items[0].version, item: items[0] };
  await writeServiceReceipt(client, staff, key, response);
  return response;
}
