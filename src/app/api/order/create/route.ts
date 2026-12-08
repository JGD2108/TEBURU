import { NextResponse } from 'next/server';
import { getPoolClient } from '@/lib/db';
import { isGuestFailure, requireGuestSession } from '@/lib/guest-session';
import { parseOrderItems } from '@/lib/order-items';

export async function POST(request: Request) {
  let client;
  try {
    const { items: rawItems } = await request.json();
    const items = parseOrderItems(rawItems);
    if (!items) {
      return NextResponse.json({ error: 'El carrito no es válido' }, { status: 400 });
    }
    const guest = await requireGuestSession(request);
    if (isGuestFailure(guest)) return guest;

    client = await getPoolClient();
    await client.query('BEGIN');
    const session = await client.query<{ restaurant_id: string }>('SELECT restaurant_id FROM sessions WHERE id = $1 AND status = $2 FOR NO KEY UPDATE', [guest.sessionId, 'active']);
    if (!session.rows[0]) throw new Error('SESSION_CLOSED');
    const orderRes = await client.query(
      `INSERT INTO orders (restaurant_id, session_id, user_id, status) VALUES ($1, $2, $3, 'pending') RETURNING id`,
      [session.rows[0].restaurant_id, guest.sessionId, guest.guestId]
    );

    for (const item of items) {
      const menuItem = await client.query<{ price: string; name: string }>(
        `SELECT price, name
         FROM menu_items
         WHERE id = $1 AND restaurant_id = $2 AND is_available = true
           AND char_length(btrim(name)) > 0`,
        [item.menu_item_id, session.rows[0].restaurant_id]
      );
      if (!menuItem.rows[0]) throw new Error('Un artículo ya no está disponible');
      await client.query(
        `INSERT INTO order_items (restaurant_id, order_id, menu_item_id, item_name, quantity, notes, unit_price)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [session.rows[0].restaurant_id, orderRes.rows[0].id, item.menu_item_id, menuItem.rows[0].name, item.qty, item.notes, menuItem.rows[0].price]
      );
    }
    await client.query('COMMIT');
    return NextResponse.json({ success: true, order_id: orderRes.rows[0].id });
  } catch (error: unknown) {
    if (client) await client.query('ROLLBACK').catch(() => undefined);
    console.error('Create order error:', error);
    return NextResponse.json({ error: error instanceof Error && error.message === 'INVALID_ITEM' ? 'Un artículo del pedido no es válido' : 'No se pudo crear el pedido' }, { status: error instanceof Error && error.message === 'INVALID_ITEM' ? 400 : 500 });
  } finally {
    client?.release();
  }
}
