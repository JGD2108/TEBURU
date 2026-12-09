import type { PoolClient } from 'pg';

/** The only detailed admin projection: one row per active session/table group. */
export async function getOperationalProjection(client: PoolClient, restaurantId: string) {
  const result = await client.query(`
    WITH active_groups AS (
      SELECT s.id AS session_id,
             min(t.table_number) AS primary_table_number,
             array_agg(t.id ORDER BY t.table_number) AS table_ids,
             array_agg(t.table_number ORDER BY t.table_number) AS table_numbers,
             min(su.name) AS customer_name
      FROM sessions s
      JOIN tables t ON t.current_session_id = s.id AND t.restaurant_id = s.restaurant_id
      LEFT JOIN session_users su ON su.session_id = s.id AND su.restaurant_id = s.restaurant_id
      WHERE s.restaurant_id = $1 AND s.status = 'active'
      GROUP BY s.id
    )
    SELECT g.session_id, g.table_ids, g.table_numbers, g.customer_name,
           COALESCE(orders.orders, '[]'::json) AS orders,
           COALESCE(orders.active_order_count, 0)::int AS active_order_count
    FROM active_groups g
    LEFT JOIN LATERAL (
      SELECT json_agg(json_build_object(
        'id', o.id, 'status', o.status, 'created_at', o.created_at,
        'items', item_rows.items
      ) ORDER BY o.created_at, o.id) AS orders,
      count(*) FILTER (WHERE o.status IN ('pending', 'preparing', 'ready')) AS active_order_count
      FROM orders o
      JOIN LATERAL (
        SELECT COALESCE(json_agg(json_build_object(
          'id', oi.id, 'name', COALESCE(NULLIF(oi.item_name, ''), mi.name),
          'quantity', oi.quantity, 'status', oi.kitchen_status, 'delivered_at', oi.delivered_at,
          'ready_quantity', oi.ready_quantity, 'served_quantity', oi.served_quantity,
          'cancelled_quantity', oi.cancelled_quantity, 'pending_quantity', oi.pending_quantity,
          'service_course_name', oi.service_course_name
        ) ORDER BY oi.id), '[]'::json) AS items
        FROM order_items oi
        LEFT JOIN menu_items mi ON mi.id = oi.menu_item_id AND mi.restaurant_id = oi.restaurant_id
        WHERE oi.order_id = o.id AND oi.restaurant_id = $1
      ) item_rows ON true
      WHERE o.session_id = g.session_id AND o.restaurant_id = $1
        AND o.status NOT IN ('delivered', 'cancelled')
    ) orders ON true
    ORDER BY g.primary_table_number`, [restaurantId]);
  return result.rows;
}
