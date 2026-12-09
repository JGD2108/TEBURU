import { NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { historicalClosurePendingItemsSql, legacyClosureEvidenceSql } from '@/lib/session-closure-history';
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
        COALESCE(order_history.total_spent, 0) AS total_spent,
        order_history.orders_detail,
        closure.resolution AS closure
      FROM sessions s
      JOIN tables t ON s.table_id = t.id AND t.restaurant_id = s.restaurant_id
      LEFT JOIN staff st ON s.waiter_id = st.user_id AND st.restaurant_id = s.restaurant_id
      LEFT JOIN LATERAL (
        SELECT evidence.approved_ids,
          json_build_object('reason', e.reason, 'pending_items', ${historicalClosurePendingItemsSql}) AS resolution
        FROM table_operation_events e
        ${legacyClosureEvidenceSql}
        WHERE e.session_id = s.id AND e.restaurant_id = s.restaurant_id
          AND e.operation = 'force_close' AND e.result = 'success'
        ORDER BY e.created_at DESC, e.id DESC
        LIMIT 1
      ) closure ON true
      LEFT JOIN LATERAL (
        SELECT SUM(lines.subtotal) AS total_spent,
          json_agg(json_build_object('customer_name', su.name, 'items', lines.items)
            ORDER BY o.created_at, o.id) AS orders_detail
        FROM orders o
        JOIN session_users su ON o.user_id = su.id AND su.restaurant_id = s.restaurant_id
        CROSS JOIN LATERAL (
          SELECT SUM(consumption.quantity * oi.unit_price) AS subtotal,
            json_agg(json_build_object(
              'quantity', oi.quantity,
              'consumed_quantity', consumption.quantity,
              'served_quantity', CASE WHEN closure.approved_ids ? oi.id::text THEN 0 ELSE oi.served_quantity END,
              'cancelled_quantity', oi.cancelled_quantity,
              'item_name', COALESCE(NULLIF(oi.item_name, ''), mi.name),
              'menu_item', COALESCE(NULLIF(oi.item_name, ''), mi.name),
              'price', oi.unit_price,
              'events', COALESCE(actions.events, '[]'::json)
            ) ORDER BY oi.id) AS items
          FROM order_items oi
          LEFT JOIN menu_items mi ON mi.id = oi.menu_item_id AND mi.restaurant_id = o.restaurant_id
          LEFT JOIN LATERAL (
            SELECT json_agg(json_build_object(
                'id', e.id,
                'type', e.event_type,
                'quantity', e.metadata -> 'quantity',
                'reason', e.metadata ->> 'reason',
                'actor_name', actor.name,
                'delivery_event_id', e.metadata ->> 'delivery_event_id',
                'created_at', CASE WHEN e.metadata ->> 'legacy_backfill' = 'true'
                  THEN (e.metadata ->> 'legacy_confirmation_at')::timestamptz ELSE e.created_at END
              ) ORDER BY e.created_at, e.id) AS events
            FROM order_events e
            LEFT JOIN staff actor ON actor.user_id = e.actor_staff_id AND actor.restaurant_id = o.restaurant_id
            WHERE e.order_id = o.id AND e.order_item_id = oi.id
              AND e.event_type IN ('item_delivered', 'item_cancelled', 'item_preparation_corrected', 'item_delivery_corrected')
          ) actions ON true
          CROSS JOIN LATERAL (
            SELECT CASE WHEN s.use_legacy_history_amount THEN oi.quantity ELSE oi.current_quantity END AS quantity
          ) consumption
          WHERE oi.order_id = o.id AND oi.restaurant_id = s.restaurant_id
        ) lines
        WHERE o.session_id = s.id AND o.restaurant_id = s.restaurant_id
      ) order_history ON true
      WHERE s.status = 'closed' AND s.restaurant_id = $1
      ORDER BY s.ended_at DESC
      LIMIT 100;
    `, [staff.restaurantId]);

    return NextResponse.json({ success: true, data: rows });
  } catch (error) {
    console.error("History API Error:", error);
    return NextResponse.json({ error: 'No se pudo cargar el historial' }, { status: 500 });
  }
}
