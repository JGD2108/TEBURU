import { NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { isAuthorizationFailure, requireRole } from '@/lib/auth';
import { canReceiveReadyItemAlert, type ReadyItemAlert } from '@/lib/ready-item-alerts';

export async function GET(request: Request) {
  const staff = await requireRole(request, 'admin', 'waiter');
  if (isAuthorizationFailure(staff)) return staff;
  try {
    const { rows } = await query(`
      SELECT t.id, t.table_number, t.capacity, t.status, t.needs_attention,
        t.current_session_id, t.assigned_waiter_id,
        CASE WHEN t.current_session_id IS NULL THEN NULL ELSE COALESCE(t.access_code, active_session.code) END AS session_access_code,
        roulette.result AS payer_roulette,
        CASE WHEN assigned_waiter.user_id IS NULL THEN NULL ELSE json_build_object(
          'user_id', assigned_waiter.user_id,
          'name', assigned_waiter.name
        ) END AS assigned_waiter,
        COALESCE(t.assigned_waiter_id = $1, false) AS is_assigned_to_current_staff,
        ARRAY(SELECT grouped.table_number FROM tables grouped WHERE grouped.current_session_id = t.current_session_id AND grouped.restaurant_id = t.restaurant_id ORDER BY grouped.table_number) AS group_table_numbers,
        CASE
          -- A waiter may discover an unassigned/foreign table, but detailed
          -- tickets remain private until the table is assigned to that waiter.
          -- Administrators retain the operational overview for the restaurant.
          WHEN $3 = 'admin' OR (active_session.waiter_id = $1 AND t.assigned_waiter_id = $1) THEN COALESCE((
            SELECT json_agg(json_build_object(
              'order_id', o.id, 'status', o.status, 'customer_name', su.name,
              'items', (
                SELECT json_agg(json_build_object(
                  'order_item_id', oi.id,
                  'quantity', oi.quantity,
                  'ready_quantity', oi.ready_quantity,
                  'served_quantity', oi.served_quantity,
                  'cancelled_quantity', oi.cancelled_quantity,
                  'servable_quantity', oi.servable_quantity,
                  'pending_quantity', oi.pending_quantity,
                  'version', oi.version,
                  'service_course_name', oi.service_course_name,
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
          ), '[]'::json)
          ELSE '[]'::json
        END AS active_orders
      FROM tables t
      LEFT JOIN sessions active_session ON active_session.id = t.current_session_id
        AND active_session.restaurant_id = t.restaurant_id AND active_session.status = 'active'
      LEFT JOIN LATERAL (
        SELECT json_build_object('winner_name', winner.name, 'total', r.total, 'created_at', r.created_at) AS result
        FROM table_payer_roulette_results r JOIN session_users winner ON winner.id = r.winner_session_user_id
        WHERE r.session_id = t.current_session_id AND r.restaurant_id = t.restaurant_id
        LIMIT 1
      ) roulette ON true
      LEFT JOIN staff assigned_waiter
        ON assigned_waiter.user_id = t.assigned_waiter_id
       AND assigned_waiter.restaurant_id = t.restaurant_id
      WHERE t.restaurant_id = $2
      ORDER BY t.table_number ASC;
    `, [staff.userId, staff.restaurantId, staff.role]);
    const { rows: readyItemRows } = await query<ReadyItemAlert>(`
      SELECT
        oi.id AS order_item_id,
        o.id AS order_id,
        s.id AS session_id,
        s.assignment_revision,
        oi.version,
        oi.service_course_name,
        oi.servable_quantity,
        oi.pending_quantity,
        responsible_table.table_number,
        COALESCE(NULLIF(oi.item_name, ''), mi.name) AS item_name,
        s.waiter_id,
        oi.ready_at
      FROM order_items oi
      JOIN orders o
        ON o.id = oi.order_id AND o.restaurant_id = oi.restaurant_id
      JOIN sessions s
        ON s.id = o.session_id AND s.restaurant_id = o.restaurant_id AND s.status = 'active'
      JOIN LATERAL (
        SELECT t.table_number
        FROM tables t
        WHERE t.current_session_id = o.session_id
          AND t.restaurant_id = o.restaurant_id
        ORDER BY t.table_number ASC
        LIMIT 1
      ) responsible_table ON true
      LEFT JOIN menu_items mi
        ON mi.id = oi.menu_item_id AND mi.restaurant_id = oi.restaurant_id
      WHERE oi.restaurant_id = $2
        AND oi.servable_quantity > 0
        AND ($3 = 'admin' OR (
          s.waiter_id = $1 AND NOT EXISTS (
            SELECT 1 FROM tables assigned
            WHERE assigned.current_session_id = s.id AND assigned.restaurant_id = s.restaurant_id
              AND assigned.assigned_waiter_id IS DISTINCT FROM $1
          )
        ))
      ORDER BY oi.ready_at ASC NULLS LAST, responsible_table.table_number ASC, oi.id ASC;
    `, [staff.userId, staff.restaurantId, staff.role]);

    // The SQL filter is the authorization boundary. This extra typed guard
    // keeps the contract safe if the projection changes in a later query edit.
    const ready_item_alerts = readyItemRows.filter((alert) => canReceiveReadyItemAlert(staff, alert));
    return NextResponse.json({ success: true, data: rows, ready_item_alerts });
  } catch (error: unknown) {
    console.error('Salon API error:', error);
    return NextResponse.json({ error: 'No se pudo cargar el salón' }, { status: 500 });
  }
}
