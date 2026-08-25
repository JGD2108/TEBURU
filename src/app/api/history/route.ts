import { NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { isAuthorizationFailure, requireRole } from '@/lib/auth';

export async function GET(request: Request) {
  const staff = await requireRole(request, 'admin');
  if (isAuthorizationFailure(staff)) return staff;
  try {
    const { rows } = await query(`
      SELECT 
        s.id as session_id,
        t.table_number,
        s.started_at,
        s.ended_at,
        st.name as waiter_name,
        COALESCE(
          (SELECT SUM(oi.quantity * oi.unit_price) 
           FROM orders o 
           JOIN order_items oi ON o.id = oi.order_id 
           WHERE o.session_id = s.id AND o.restaurant_id = s.restaurant_id), 0
        ) as total_spent,
        (
          SELECT json_agg(json_build_object(
            'customer_name', su.name,
            'items', (
              SELECT json_agg(json_build_object(
                'quantity', oi.quantity,
                'item_name', COALESCE(NULLIF(oi.item_name, ''), mi.name),
                'menu_item', COALESCE(NULLIF(oi.item_name, ''), mi.name),
                'price', oi.unit_price
              ))
              FROM order_items oi
              LEFT JOIN menu_items mi ON mi.id = oi.menu_item_id AND mi.restaurant_id = o.restaurant_id
              WHERE oi.order_id = o.id AND oi.restaurant_id = o.restaurant_id
            )
          ))
          FROM orders o
          JOIN session_users su ON o.user_id = su.id AND su.restaurant_id = s.restaurant_id
          WHERE o.session_id = s.id AND o.restaurant_id = s.restaurant_id
        ) as orders_detail
      FROM sessions s
      JOIN tables t ON s.table_id = t.id AND t.restaurant_id = s.restaurant_id
      LEFT JOIN staff st ON s.waiter_id = st.user_id AND st.restaurant_id = s.restaurant_id
      WHERE s.status = 'closed' AND s.restaurant_id = $1
      ORDER BY s.ended_at DESC
      LIMIT 100;
    `, [staff.restaurantId]);

    return NextResponse.json({ success: true, data: rows });
  } catch (error: any) {
    console.error("History API Error:", error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
