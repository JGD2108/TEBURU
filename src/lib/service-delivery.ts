import type { PoolClient } from 'pg';
import type { StaffSession } from '@/lib/auth';
import {
  assertDeliveryAssignment, assertServiceActor, assertSessionCanChange,
  isServiceId, isServiceQuantity, isServiceRevision, isServiceVersion, lockDeliverySessions,
  readServiceReceipt, recordServiceEvent, ServiceError, serviceItemColumns, writeServiceReceipt, type ServiceItem,
} from '@/lib/deliveries';
import { projectServiceEligibility, type DeliveryMode, type ServiceEligibilityLine } from '@/lib/service-eligibility';

export function parseServiceDelivery(payload: Record<string, unknown>, changeMode: boolean) {
  const { order_id, session_id, assignment_revision, operation_id, service_revision,
    delivery_mode, order_item_id, service_course_id, quantity, version } = payload;
  if (!isServiceId(order_id) || !isServiceId(session_id) || !isServiceId(operation_id) ||
      !isServiceRevision(assignment_revision)) return null;
  const target = {
    order_id: order_id.toLowerCase(), session_id: session_id.toLowerCase(),
    operation_id: operation_id.toLowerCase(), assignment_revision,
  };
  if (changeMode) {
    if ((delivery_mode !== 'as_ready' && delivery_mode !== 'by_course') || !isServiceRevision(service_revision)) return null;
    return { ...target, kind: 'mode', delivery_mode, service_revision } as const;
  }
  if (isServiceId(order_item_id) && service_course_id === undefined && isServiceQuantity(quantity) &&
      isServiceVersion(version) && (service_revision === undefined || isServiceRevision(service_revision))) {
    return { ...target, kind: 'item', order_item_id: order_item_id.toLowerCase(), quantity, version, service_revision } as const;
  }
  if (isServiceId(service_course_id) && order_item_id === undefined && quantity === undefined &&
      version === undefined && isServiceRevision(service_revision)) {
    return { ...target, kind: 'course', service_course_id: service_course_id.toLowerCase(), service_revision } as const;
  }
  return null;
}

type DeliveryRequest = NonNullable<ReturnType<typeof parseServiceDelivery>>;
type ServiceOrder = {
  status: string;
  delivery_mode: DeliveryMode;
  delivery_mode_locked: boolean;
  service_revision: string;
};
type ServiceOrderLine = ServiceItem & ServiceEligibilityLine;

async function lockServiceOrder(client: PoolClient, restaurantId: string, sessionId: string, orderId: string) {
  const { rows: [order] } = await client.query<ServiceOrder>(
    `SELECT status, delivery_mode, delivery_mode_locked, service_revision FROM orders
     WHERE restaurant_id = $1 AND session_id = $2 AND id = $3 FOR UPDATE`,
    [restaurantId, sessionId, orderId],
  );
  if (!order || order.status === 'cancelled') throw new ServiceError(409, 'El pedido no está disponible en esta sesión');
  const { rows: lines } = await client.query<ServiceOrderLine>(
    `SELECT ${serviceItemColumns}, oi.id AS order_item_id,
       COALESCE(oi.service_course_id, oi.restaurant_id) AS service_course_id, oi.service_course_name, oi.service_course_order
     FROM order_items oi WHERE oi.restaurant_id = $1 AND oi.order_id = $2 ORDER BY oi.id FOR UPDATE`,
    [restaurantId, orderId],
  );
  return { order, lines };
}

async function confirmLine(client: PoolClient, staff: StaffSession, current: ServiceOrderLine, quantity: number, request: DeliveryRequest, occurredAt: Date) {
  const { rows: [item] } = await client.query<ServiceItem>(
    `UPDATE order_items oi
     SET served_quantity = served_quantity + $1,
         delivered_at = CASE WHEN pending_quantity = $1 THEN $4 ELSE delivered_at END,
         version = version + 1
     WHERE oi.id = $2 AND oi.restaurant_id = $3
     RETURNING ${serviceItemColumns}`,
    [quantity, current.id, staff.restaurantId, occurredAt],
  );
  const delivery = await recordServiceEvent(client, staff, {
    item, eventType: 'item_delivered', occurredAt,
    metadata: {
      quantity, operation_id: request.operation_id,
      previous_served_quantity: current.served_quantity, served_quantity: item.served_quantity,
      ...(request.kind === 'course' && { service_course_id: request.service_course_id }),
    },
  });
  return { item, delivery: { ...delivery, quantity } };
}

export async function applyServiceDelivery(client: PoolClient, staff: StaffSession, request: DeliveryRequest) {
  const { session_id, order_id, assignment_revision, operation_id, service_revision } = request;
  await assertServiceActor(client, staff);
  const sessions = await lockDeliverySessions(client, staff.restaurantId, [session_id]);
  const session = sessions.get(session_id);
  if (!session) throw new ServiceError(409, 'La sesión no está disponible');
  assertDeliveryAssignment(staff, session, assignment_revision);

  const context = { order_id, assignment_revision, service_revision };
  const key = {
    sessionId: session_id, operationId: operation_id,
    targetId: request.kind === 'item' ? request.order_item_id : order_id,
    action: request.kind === 'item' ? 'deliver_item' : request.kind === 'course' ? 'deliver_course' : 'change_delivery_mode',
    request: request.kind === 'item' ? { ...context, quantity: request.quantity, version: request.version }
      : request.kind === 'course' ? { ...context, service_course_id: request.service_course_id }
      : { ...context, delivery_mode: request.delivery_mode },
  };
  const receipt = await readServiceReceipt(client, staff, key);
  if (receipt) return receipt;

  assertSessionCanChange(session);
  const { order, lines } = await lockServiceOrder(client, staff.restaurantId, session_id, order_id);
  if (service_revision !== undefined && order.service_revision !== service_revision) {
    throw new ServiceError(409, 'Cambió el pedido. Actualiza el salón');
  }

  const { rows: [{ occurred_at }] } = await client.query<{ occurred_at: Date }>('SELECT clock_timestamp() AS occurred_at');
  const base = { success: true, session_id, order_id };
  let response;
  if (request.kind === 'mode') {
    if (order.delivery_mode_locked || !lines.some((line) => line.pending_quantity > 0)) {
      throw new ServiceError(409, 'La modalidad de entrega ya no se puede cambiar');
    }
    let revision = order.service_revision;
    if (order.delivery_mode !== request.delivery_mode) {
      const { rows: [{ service_revision: nextRevision }] } = await client.query<{ service_revision: string }>(
        `UPDATE orders SET delivery_mode = $1, service_revision = service_revision + 1
         WHERE id = $2 AND restaurant_id = $3 RETURNING service_revision`,
        [request.delivery_mode, order_id, staff.restaurantId],
      );
      revision = nextRevision;
      await recordServiceEvent(client, staff, {
        item: { id: null, order_id }, eventType: 'order_delivery_mode_changed', occurredAt: occurred_at,
        metadata: { operation_id, previous_delivery_mode: order.delivery_mode, delivery_mode: request.delivery_mode },
      });
    }
    response = { ...base, delivery_mode: request.delivery_mode, service_revision: revision };
  } else {
    const actions = projectServiceEligibility(order.delivery_mode, lines);
    const linesById = new Map(lines.map((line) => [line.id, line] as const));
    let targets;
    if (request.kind === 'item') {
      const eligible = actions.find((action) => action.kind === 'item' && action.order_item_id === request.order_item_id);
      const current = linesById.get(request.order_item_id);
      if (!eligible || !current || current.version !== request.version || request.quantity > eligible.quantity) {
        throw new ServiceError(409, 'El platillo ya no se puede servir en esa cantidad. Actualiza el salón');
      }
      targets = [{ order_item_id: request.order_item_id, quantity: request.quantity }];
    } else {
      const eligible = actions.find((action) => action.kind === 'course' && action.service_course_id === request.service_course_id);
      if (eligible?.kind !== 'course') throw new ServiceError(409, 'Este tiempo de servicio ya no se puede entregar. Actualiza el salón');
      targets = eligible.lines;
    }

    const deliveries = [];
    for (const target of targets) {
      deliveries.push(await confirmLine(client, staff, linesById.get(target.order_item_id)!, target.quantity, request, occurred_at));
    }
    if (!order.delivery_mode_locked) {
      await client.query('UPDATE orders SET delivery_mode_locked = true WHERE id = $1 AND restaurant_id = $2', [order_id, staff.restaurantId]);
    }
    response = request.kind === 'course'
      ? { ...base, service_course_id: request.service_course_id, deliveries }
      : { ...base, ...deliveries[0] };
  }
  await writeServiceReceipt(client, staff, key, response);
  return response;
}
