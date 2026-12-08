import { NextResponse } from 'next/server';
import { getPoolClient } from '@/lib/db';
import { isGuestFailure, requireGuestSession } from '@/lib/guest-session';
import { lockGuestServiceSession, ServiceError } from '@/lib/deliveries';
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
    await lockGuestServiceSession(client, guest);
    const orderRes = await client.query(
      `INSERT INTO orders (restaurant_id, session_id, user_id, status) VALUES ($1, $2, $3, 'pending') RETURNING id`,
      [guest.restaurantId, guest.sessionId, guest.guestId]
    );

    const { rows: menuItems } = await client.query<{
      id: string; price: string; name: string; service_course_id: string;
      service_course_name: string; service_course_order: number;
    }>(
      `SELECT mi.id, mi.price, mi.name, sc.id AS service_course_id,
         sc.name AS service_course_name, sc.sort_order AS service_course_order
       FROM menu_items mi
       JOIN service_courses sc ON sc.restaurant_id = mi.restaurant_id
         AND sc.id = COALESCE(mi.service_course_id, mi.restaurant_id)
       WHERE mi.restaurant_id = $1 AND mi.id = ANY($2::uuid[])
         AND mi.is_available AND char_length(btrim(mi.name)) > 0`,
      [guest.restaurantId, items.map((item) => item.menu_item_id)],
    );
    const menuById = new Map(menuItems.map((item) => [item.id, item]));
    for (const item of items) {
      const menuItem = menuById.get(item.menu_item_id.toLowerCase());
      if (!menuItem) throw new Error('Un artículo ya no está disponible');
      await client.query(
        `INSERT INTO order_items (
           restaurant_id, order_id, menu_item_id, item_name, quantity, notes, unit_price,
           service_course_id, service_course_name, service_course_order
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [guest.restaurantId, orderRes.rows[0].id, menuItem.id, menuItem.name, item.qty, item.notes, menuItem.price,
          menuItem.service_course_id, menuItem.service_course_name, menuItem.service_course_order],
      );
    }
    await client.query('COMMIT');
    return NextResponse.json({ success: true, order_id: orderRes.rows[0].id });
  } catch (error: unknown) {
    if (client) await client.query('ROLLBACK').catch(() => undefined);
    if (error instanceof ServiceError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error('Create order error:', error);
    return NextResponse.json({ error: error instanceof Error && error.message === 'INVALID_ITEM' ? 'Un artículo del pedido no es válido' : 'No se pudo crear el pedido' }, { status: error instanceof Error && error.message === 'INVALID_ITEM' ? 400 : 500 });
  } finally {
    client?.release();
  }
}
