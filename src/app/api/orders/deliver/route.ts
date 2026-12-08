import { NextResponse } from 'next/server';
import { getPoolClient } from '@/lib/db';
import { isAuthorizationFailure, requireRole } from '@/lib/auth';
import {
  assertDeliveryAssignment, assertServiceActor, assertSessionCanChange, isServiceId,
  isServiceQuantity, isServiceRevision, isServiceVersion, lockDeliverySessions, lockServiceItem,
  readServiceReceipt, recordServiceEvent, ServiceError, serviceItemColumns, writeServiceReceipt,
  type ServiceItem,
} from '@/lib/deliveries';

export async function POST(request: Request) {
  const staff = await requireRole(request, 'admin', 'waiter');
  if (isAuthorizationFailure(staff)) return staff;

  const payload = await request.json().catch(() => null);
  const { session_id, order_id, order_item_id, quantity, assignment_revision, version, operation_id } = payload ?? {};
  if (!isServiceId(session_id) || !isServiceId(order_id) || !isServiceId(order_item_id) ||
      !isServiceId(operation_id) || !isServiceQuantity(quantity) || !isServiceVersion(version) ||
      !isServiceRevision(assignment_revision)) {
    return NextResponse.json({ error: 'Entrega inválida' }, { status: 400 });
  }

  const sessionId = session_id.toLowerCase();
  const orderId = order_id.toLowerCase();
  const itemId = order_item_id.toLowerCase();
  const key = {
    sessionId, targetId: itemId, operationId: operation_id, action: 'deliver_item',
    request: { order_id: orderId, quantity, assignment_revision, version },
  };
  let client;
  try {
    client = await getPoolClient();
    await client.query('BEGIN');
    await assertServiceActor(client, staff);
    const sessions = await lockDeliverySessions(client, staff.restaurantId, [sessionId]);
    const session = sessions.get(sessionId);
    if (!session) throw new ServiceError(409, 'La sesión no está disponible');
    assertDeliveryAssignment(staff, session, assignment_revision);

    const receipt = await readServiceReceipt(client, staff, key);
    if (receipt) {
      await client.query('COMMIT');
      return NextResponse.json(receipt);
    }

    assertSessionCanChange(session);
    const current = await lockServiceItem(client, staff.restaurantId, sessionId, itemId);
    if (current.order_id !== orderId || current.version !== version) {
      throw new ServiceError(409, 'Cambió el saldo del platillo. Actualiza el salón');
    }
    if (quantity > current.servable_quantity) throw new ServiceError(409, 'La cantidad supera las unidades listas para servir');

    const { rows: [item] } = await client.query<ServiceItem>(
      `UPDATE order_items oi
       SET served_quantity = served_quantity + $1,
           delivered_at = CASE WHEN pending_quantity = $1 THEN statement_timestamp() ELSE delivered_at END,
           version = version + 1
       WHERE oi.id = $2 AND oi.restaurant_id = $3
       RETURNING ${serviceItemColumns}`,
      [quantity, itemId, staff.restaurantId],
    );
    const delivery = await recordServiceEvent(client, staff, {
      item, eventType: 'item_delivered',
      metadata: { quantity, operation_id, previous_served_quantity: current.served_quantity, served_quantity: item.served_quantity },
    });
    const response = { success: true, session_id: sessionId, order_id: orderId, item, delivery: { ...delivery, quantity } };
    await writeServiceReceipt(client, staff, key, response);
    await client.query('COMMIT');
    return NextResponse.json(response);
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => undefined);
    if (error instanceof ServiceError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error('Order delivery error:', error);
    return NextResponse.json({ error: 'No se pudo confirmar la entrega' }, { status: 500 });
  } finally {
    client?.release();
  }
}
