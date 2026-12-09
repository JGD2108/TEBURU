import { NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { isAuthorizationFailure, requireRole } from '@/lib/auth';
import { projectReadyAlerts, type SalonDeliveryTable } from '@/lib/ready-item-alerts';

export async function GET(request: Request) {
  const staff = await requireRole(request, 'admin', 'waiter');
  if (isAuthorizationFailure(staff)) return staff;
  try {
    const { rows } = await query<SalonDeliveryTable & { observed_at?: Date }>(`
      SELECT statement_timestamp() AS observed_at,
        t.id, t.table_number, t.capacity, t.status, t.needs_attention, settings.service_delay_minutes,
        t.current_session_id, t.assigned_waiter_id, active_session.assignment_revision,
        active_session.waiter_id AS session_waiter_id, delivery_access.can_serve AS can_manage_delivery,
        ($3 = 'waiter' AND delivery_access.can_serve) AS can_correct_deliveries,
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
          WHEN delivery_access.can_serve THEN COALESCE((
            SELECT json_agg(json_build_object(
              'order_id', o.id, 'status', o.status, 'customer_name', su.name,
              'delivery_mode', o.delivery_mode, 'delivery_mode_locked', o.delivery_mode_locked,
              'service_revision', o.service_revision::text, 'waits', wait.state,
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
                  'delivery_history', COALESCE((
                    SELECT json_agg(json_build_object(
                      'id', delivery.id,
                      'quantity', (delivery.metadata->>'quantity')::int,
                      'correctable_quantity', (delivery.metadata->>'quantity')::int - adjustments.quantity,
                      'actor_user_id', delivery.metadata->>'authenticated_actor_user_id',
                      'actor_name', delivery_actor.name,
                      'confirmed_at', CASE WHEN delivery.metadata->>'legacy_backfill' = 'true'
                        THEN (delivery.metadata->>'legacy_confirmation_at')::timestamptz ELSE delivery.created_at END,
                      'corrections', adjustments.corrections
                    ) ORDER BY delivery.created_at DESC, delivery.id)
                    FROM order_events delivery
                    LEFT JOIN staff delivery_actor
                      ON delivery_actor.user_id = delivery.actor_staff_id AND delivery_actor.restaurant_id = oi.restaurant_id
                    CROSS JOIN LATERAL (
                      SELECT COALESCE(SUM((adjustment.metadata->>'quantity')::int)::int, 0) AS quantity,
                        COALESCE(json_agg(json_build_object(
                          'id', adjustment.id,
                          'quantity', (adjustment.metadata->>'quantity')::int,
                          'reason', adjustment.metadata->>'reason',
                          'actor_user_id', adjustment.metadata->>'authenticated_actor_user_id',
                          'actor_name', adjustment_actor.name,
                          'created_at', adjustment.created_at
                        ) ORDER BY adjustment.created_at, adjustment.id), '[]'::json) AS corrections
                      FROM order_events adjustment
                      LEFT JOIN staff adjustment_actor
                        ON adjustment_actor.user_id = adjustment.actor_staff_id AND adjustment_actor.restaurant_id = oi.restaurant_id
                      WHERE adjustment.order_id = delivery.order_id AND adjustment.order_item_id = delivery.order_item_id
                        AND adjustment.event_type = 'item_delivery_corrected'
                        AND adjustment.metadata->>'delivery_event_id' = delivery.id::text
                    ) adjustments
                    WHERE delivery.order_id = o.id AND delivery.order_item_id = oi.id AND delivery.event_type = 'item_delivered'
                  ), '[]'::json),
                  'service_course_id', COALESCE(oi.service_course_id, oi.restaurant_id),
                  'service_course_name', oi.service_course_name,
                  'ready_at', oi.ready_at,
                  'service_course_order', oi.service_course_order,
                  'item_name', COALESCE(NULLIF(oi.item_name, ''), mi.name),
                  'menu_item', COALESCE(NULLIF(oi.item_name, ''), mi.name),
                  'notes', oi.notes,
                  'status', oi.kitchen_status
                ) ORDER BY oi.service_course_order, oi.id)
                FROM order_items oi
                LEFT JOIN menu_items mi ON mi.id = oi.menu_item_id AND mi.restaurant_id = o.restaurant_id
                WHERE oi.order_id = o.id AND oi.restaurant_id = o.restaurant_id
              )
            ) ORDER BY o.created_at, o.id)
            FROM orders o JOIN session_users su ON o.user_id = su.id AND su.restaurant_id = t.restaurant_id
            LEFT JOIN order_service_waits wait ON wait.order_id = o.id
            WHERE o.session_id = t.current_session_id AND o.restaurant_id = t.restaurant_id
              AND active_session.id IS NOT NULL AND o.status <> 'cancelled'
          ), '[]'::json)
          ELSE '[]'::json
        END AS active_orders
      FROM tables t
      LEFT JOIN restaurant_settings settings ON settings.restaurant_id = t.restaurant_id
      LEFT JOIN sessions active_session ON active_session.id = t.current_session_id
        AND active_session.restaurant_id = t.restaurant_id AND active_session.status = 'active'
      CROSS JOIN LATERAL (
        SELECT active_session.id IS NOT NULL AND ($3 = 'admin' OR (
          active_session.waiter_id = $1 AND NOT EXISTS (
            SELECT 1 FROM tables assigned
            WHERE assigned.current_session_id = active_session.id AND assigned.restaurant_id = active_session.restaurant_id
              AND assigned.assigned_waiter_id IS DISTINCT FROM $1
          )
        )) AS can_serve
      ) delivery_access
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
    const alerts = projectReadyAlerts(rows, rows[0]?.observed_at ?? new Date());
    for (const table of rows) {
      delete table.observed_at;
      delete table.service_delay_minutes;
      for (const order of table.active_orders) delete order.waits;
    }
    return NextResponse.json({ success: true, data: rows, ...alerts });
  } catch (error: unknown) {
    console.error('Salon API error:', error);
    return NextResponse.json({ error: 'No se pudo cargar el salón' }, { status: 500 });
  }
}
