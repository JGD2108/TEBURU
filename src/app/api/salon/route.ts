import { NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { isAuthorizationFailure, requireRole } from '@/lib/auth';

export async function GET(request: Request) {
  const staff = await requireRole(request, 'admin', 'waiter');
  if (isAuthorizationFailure(staff)) return staff;
  try {
    const { rows } = await query(`
      SELECT t.id, t.table_number, t.capacity, t.status, t.access_code, t.needs_attention,
        t.current_session_id, t.assigned_waiter_id,
        CASE WHEN assigned_waiter.user_id IS NULL THEN NULL ELSE json_build_object(
          'user_id', assigned_waiter.user_id,
          'name', assigned_waiter.name
        ) END AS assigned_waiter,
        COALESCE(t.assigned_waiter_id = $1, false) AS is_assigned_to_current_staff,
        ARRAY(SELECT grouped.table_number FROM tables grouped WHERE grouped.current_session_id = t.current_session_id AND grouped.restaurant_id = t.restaurant_id ORDER BY grouped.table_number) AS group_table_numbers,
        (
          SELECT json_agg(json_build_object(
            'order_id', o.id, 'status', o.status, 'customer_name', su.name,
            'items', (
              SELECT json_agg(json_build_object(
                'quantity', oi.quantity,
                'item_name', COALESCE(NULLIF(oi.item_name, ''), mi.name),
                'menu_item', COALESCE(NULLIF(oi.item_name, ''), mi.name),
                'notes', oi.notes,
                'status', oi.kitchen_status
              ))
              FROM order_items oi
              LEFT JOIN menu_items mi ON mi.id = oi.menu_item_id AND mi.restaurant_id = o.restaurant_id
              WHERE oi.order_id = o.id AND oi.restaurant_id = o.restaurant_id
            )
          ))
          FROM orders o JOIN session_users su ON o.user_id = su.id AND su.restaurant_id = t.restaurant_id
          WHERE o.session_id = t.current_session_id AND o.restaurant_id = t.restaurant_id
            AND o.status NOT IN ('delivered', 'cancelled')
        ) AS active_orders
      FROM tables t
      LEFT JOIN staff assigned_waiter
        ON assigned_waiter.user_id = t.assigned_waiter_id
       AND assigned_waiter.restaurant_id = t.restaurant_id
      WHERE t.restaurant_id = $2
      ORDER BY t.table_number ASC;
    `, [staff.userId, staff.restaurantId]);
    return NextResponse.json({ success: true, data: rows });
  } catch (error: unknown) {
    console.error('Salon API error:', error);
    return NextResponse.json({ error: 'No se pudo cargar el salón' }, { status: 500 });
  }
}
