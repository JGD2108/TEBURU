import { NextResponse } from 'next/server';
import { isGuestFailure, requireGuestVisit } from '@/lib/guest-session';
import { query } from '@/lib/db';

export async function GET(request: Request) {
  const guest = await requireGuestVisit(request);
  if (isGuestFailure(guest)) return guest;

  const { rows } = await query(
    `SELECT su.name AS "user", o.user_id = $2 AS is_own, COALESCE(NULLIF(oi.item_name, ''), mi.name) AS item_name,
            COALESCE(NULLIF(oi.item_name, ''), mi.name) AS item, oi.current_quantity AS qty,
            oi.unit_price::float8 AS price, o.status,
            CASE WHEN oi.pending_quantity = 0 THEN 'delivered' ELSE oi.kitchen_status END AS item_status, oi.notes
     FROM orders o
     JOIN sessions s ON s.id = o.session_id
     JOIN session_users su ON su.id = o.user_id AND su.restaurant_id = s.restaurant_id
     JOIN order_items oi ON oi.order_id = o.id AND oi.restaurant_id = s.restaurant_id
     LEFT JOIN menu_items mi ON mi.id = oi.menu_item_id AND mi.restaurant_id = s.restaurant_id
     WHERE o.session_id = $1 AND o.restaurant_id = s.restaurant_id
       AND o.status <> 'cancelled' AND oi.current_quantity > 0
     ORDER BY o.created_at ASC, oi.id ASC`,
    [guest.sessionId, guest.guestId]
  );
  return NextResponse.json({ data: rows });
}
