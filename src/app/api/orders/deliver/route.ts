import { NextResponse } from 'next/server';
import { getPoolClient } from '@/lib/db';
import { isAuthorizationFailure, requireRole } from '@/lib/auth';

export async function POST(request: Request) {
  const staff = await requireRole(request, 'admin', 'waiter');
  if (isAuthorizationFailure(staff)) return staff;

  let client;
  try {
    const { order_id } = await request.json();
    if (typeof order_id !== 'string') {
      return NextResponse.json({ error: 'Pedido inválido' }, { status: 400 });
    }
    client = await getPoolClient();
    await client.query('BEGIN');
    const locatedOrder = await client.query<{ session_id: string }>(
      `SELECT session_id FROM orders
       WHERE id = $1 AND status = 'ready' AND restaurant_id = $2`,
      [order_id, staff.restaurantId]
    );
    const sessionId = locatedOrder.rows[0]?.session_id;
    if (!sessionId) throw new Error('ORDER_NOT_READY');
    // Lock group tables before the session/order to avoid deadlocking self-assignment.
    const { rows: groupedTables } = await client.query<{ assigned_waiter_id: string | null }>(
      `SELECT assigned_waiter_id FROM tables
       WHERE current_session_id = $1 AND restaurant_id = $2
       ORDER BY id
       FOR UPDATE`,
      [sessionId, staff.restaurantId]
    );
    const order = await client.query<{ id: string; waiter_id: string | null }>(
      `SELECT o.id, s.waiter_id
       FROM orders o JOIN sessions s ON s.id = o.session_id AND s.restaurant_id = o.restaurant_id
       WHERE o.id = $1 AND o.status = 'ready' AND o.restaurant_id = $2 AND s.status = 'active'
       FOR UPDATE OF o, s`,
      [order_id, staff.restaurantId]
    );
    const readyOrder = order.rows[0];
    if (!readyOrder) throw new Error('ORDER_NOT_READY');
    if (staff.role === 'waiter' && (readyOrder.waiter_id !== staff.userId || groupedTables.some((table) => table.assigned_waiter_id !== staff.userId))) {
      throw new Error('FORBIDDEN_ORDER');
    }
    await client.query(`UPDATE orders SET status = 'delivered' WHERE id = $1 AND restaurant_id = $2`, [order_id, staff.restaurantId]);
    const deliveredItems = await client.query<{ id: string }>(
      `UPDATE order_items SET delivered_at = now()
       WHERE order_id = $1 AND kitchen_status = 'ready' AND restaurant_id = $2
       RETURNING id`,
      [order_id, staff.restaurantId]
    );
    await client.query(
      `INSERT INTO order_events (order_id, actor_staff_id, event_type, from_status, to_status)
       VALUES ($1, $2, 'order_delivered', 'ready', 'delivered')`,
      [order_id, staff.userId]
    );
    await client.query('COMMIT');
    // Consumers can remove exactly these in-memory alerts while leaving ready
    // items belonging to other orders untouched.
    return NextResponse.json({ success: true, delivered_order_item_ids: deliveredItems.rows.map((item) => item.id) });
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => undefined);
    if (error instanceof Error && error.message === 'ORDER_NOT_READY') {
      return NextResponse.json({ error: 'El pedido no está listo o ya fue entregado' }, { status: 409 });
    }
    if (error instanceof Error && error.message === 'FORBIDDEN_ORDER') {
      return NextResponse.json({ error: 'No puedes entregar pedidos de otra mesa' }, { status: 403 });
    }
    console.error('Order delivery error:', error);
    return NextResponse.json({ error: 'No se pudo confirmar la entrega' }, { status: 500 });
  } finally {
    client?.release();
  }
}
