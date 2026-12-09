import type { PoolClient } from 'pg';
import type { StaffSession } from '@/lib/auth';
import {
  assertAssignmentRevision, assertDeliveryPermission, assertServiceActor, assertSessionCanChange,
  isServiceId, isServiceQuantity, isServiceRevision, isServiceVersion,
  lockDeliverySessions, lockServiceOrder, readServiceReceipt, recordServiceEvent, ServiceError,
  serviceItemColumns, writeServiceReceipt, type ServiceItem,
} from '@/lib/deliveries';
import {
  correctableDeliveryQuantitySql, correctedDeliveryQuantitySql, correctionEventsForDeliverySql,
} from '@/lib/delivery-correction-balance';
import { readServiceWaitClock } from '@/lib/service-wait-clock';
import { saveServiceWaits } from '@/lib/service-waits';

export function parseServiceCorrection(payload: Record<string, unknown>) {
  const { kind, order_id, order_item_id, session_id, version, operation_id, quantity, reason } = payload;
  if (!isServiceId(order_id) || !isServiceId(order_item_id) || !isServiceId(session_id) ||
      !isServiceId(operation_id) || !isServiceVersion(version) || !isServiceQuantity(quantity) ||
      typeof reason !== 'string' || !reason.trim()) {
    return null;
  }
  const target = {
    order_id: order_id.toLowerCase(), order_item_id: order_item_id.toLowerCase(),
    session_id: session_id.toLowerCase(), operation_id: operation_id.toLowerCase(),
    version, quantity, reason: reason.trim(),
  };
  if (kind === 'preparation') return { ...target, kind } as const;
  const { assignment_revision, delivery_event_id } = payload;
  if (kind === 'delivery' && isServiceRevision(assignment_revision) && isServiceId(delivery_event_id)) {
    return { ...target, kind, assignment_revision, delivery_event_id: delivery_event_id.toLowerCase() } as const;
  }
  return null;
}

type ServiceCorrection = NonNullable<ReturnType<typeof parseServiceCorrection>>;

async function returnToPreparation(client: PoolClient, staff: StaffSession, current: ServiceItem, correction: ServiceCorrection, occurredAt: Date) {
  const { quantity, operation_id, reason } = correction;
  if (quantity > current.servable_quantity) {
    throw new ServiceError(409, 'Solo puedes devolver a preparación unidades listas y sin servir');
  }

  const { rows: [item] } = await client.query<ServiceItem>(
    `UPDATE order_items oi
     SET ready_quantity = ready_quantity - $1, kitchen_status = 'preparing',
         started_at = COALESCE(started_at, statement_timestamp()),
         ready_at = CASE WHEN servable_quantity = $1 THEN NULL ELSE ready_at END,
         version = version + 1
     WHERE oi.id = $2 AND oi.restaurant_id = $3
     RETURNING ${serviceItemColumns}`,
    [quantity, current.id, staff.restaurantId],
  );
  const event = await recordServiceEvent(client, staff, {
    item, eventType: 'item_preparation_corrected', occurredAt,
    fromStatus: current.kitchen_status, toStatus: item.kitchen_status,
    metadata: { operation_id, reason, quantity, previous_ready_quantity: current.ready_quantity, ready_quantity: item.ready_quantity },
  });
  return { item, event };
}

async function returnToPending(client: PoolClient, staff: StaffSession, current: ServiceItem, correction: Extract<ServiceCorrection, { kind: 'delivery' }>, occurredAt: Date) {
  const { quantity, operation_id, reason, delivery_event_id } = correction;
  const { rows: [original] } = await client.query<{ correctable_quantity: number }>(
    `SELECT ${correctableDeliveryQuantitySql} AS correctable_quantity
     FROM order_events delivery
     JOIN order_items oi ON oi.id = delivery.order_item_id AND oi.order_id = delivery.order_id
     CROSS JOIN LATERAL (
       SELECT ${correctedDeliveryQuantitySql} AS quantity
       FROM order_events adjustment WHERE ${correctionEventsForDeliverySql}
     ) adjustments
     WHERE delivery.id = $1 AND delivery.order_item_id = $2 AND delivery.order_id = $3
       AND delivery.event_type = 'item_delivered'`,
    [delivery_event_id, current.id, current.order_id],
  );
  if (!original?.correctable_quantity || quantity > original.correctable_quantity) {
    throw new ServiceError(409, 'La cantidad supera las unidades confirmadas en esa entrega');
  }

  const { rows: [item] } = await client.query<ServiceItem>(
    `UPDATE order_items oi
     SET served_quantity = served_quantity - $1, delivered_at = NULL,
         ready_at = CASE WHEN servable_quantity = 0 THEN statement_timestamp() ELSE COALESCE(ready_at, statement_timestamp()) END,
         version = version + 1
     WHERE oi.id = $2 AND oi.restaurant_id = $3
     RETURNING ${serviceItemColumns}`,
    [quantity, current.id, staff.restaurantId],
  );
  const event = await recordServiceEvent(client, staff, {
    item, eventType: 'item_delivery_corrected', occurredAt,
    metadata: {
      delivery_event_id, operation_id, reason, quantity,
      previous_served_quantity: current.served_quantity, served_quantity: item.served_quantity,
    },
  });
  return { item, event };
}

export async function applyServiceCorrection(client: PoolClient, staff: StaffSession, correction: ServiceCorrection) {
  const { session_id, order_id, order_item_id, kind, operation_id, quantity, version, reason } = correction;
  await assertServiceActor(client, staff);
  const sessions = await lockDeliverySessions(client, staff.restaurantId, [session_id]);
  const session = sessions.get(session_id);
  if (!session) throw new ServiceError(409, 'La sesión no está disponible');
  if (correction.kind === 'delivery') assertDeliveryPermission(staff, session);

  const key = {
    sessionId: session_id, targetId: order_item_id, operationId: operation_id,
    action: kind === 'delivery' ? 'correct_delivery' : 'correct_preparation', request: correction,
  };
  const receipt = await readServiceReceipt(client, staff, key);
  if (receipt) return receipt;

  if (correction.kind === 'delivery') assertAssignmentRevision(session, correction.assignment_revision);

  assertSessionCanChange(session);
  const { order, lines } = await lockServiceOrder(client, staff.restaurantId, session_id, order_id);
  const current = lines.find((line) => line.id === order_item_id);
  if (!current || current.version !== version) {
    throw new ServiceError(409, 'Cambió el saldo del platillo. Actualiza la vista');
  }

  const occurredAt = await readServiceWaitClock(client);
  const { item, event } = correction.kind === 'preparation'
    ? await returnToPreparation(client, staff, current, correction, occurredAt)
    : await returnToPending(client, staff, current, correction, occurredAt);
  await saveServiceWaits(client, order_id, order.waits, order.delivery_mode, lines, [{
    item, ...(correction.kind === 'delivery' && { correctedDeliveryEventId: correction.delivery_event_id }),
  }], occurredAt);
  const response = {
    success: true, session_id, order_id, item,
    correction: {
      ...event, kind, quantity, reason, actor_user_id: staff.userId,
      ...(correction.kind === 'delivery' && { delivery_event_id: correction.delivery_event_id }),
    },
  };
  await writeServiceReceipt(client, staff, key, response);
  return response;
}
