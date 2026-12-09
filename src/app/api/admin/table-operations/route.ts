import { NextResponse } from 'next/server';
import { getPoolClient, query } from '@/lib/db';
import { isAuthorizationFailure, requireRole } from '@/lib/auth';
import { evaluateReservationLifecycle } from '@/lib/table-operations';
import { getOperationalProjection } from '@/lib/operational-projection';

export async function GET(request: Request) {
  const staff = await requireRole(request, 'admin', 'waiter');
  if (isAuthorizationFailure(staff)) return staff;
  if (staff.role === 'waiter') {
    try {
      const reservations = await query(`SELECT r.id, r.customer_name, r.customer_contact, r.access_code, r.party_size, r.starts_at, r.ends_at, r.status, r.waiting_since, EXISTS (SELECT 1 FROM table_reservations waiting JOIN reservation_tables wrt ON wrt.reservation_id = waiting.id JOIN reservation_tables current_rt ON current_rt.table_id = wrt.table_id WHERE current_rt.reservation_id = r.id AND waiting.restaurant_id = r.restaurant_id AND waiting.id <> r.id AND waiting.status = 'arrived' AND waiting.waiting_since IS NOT NULL AND waiting.starts_at < r.starts_at) AS waiting_conflict, r.notes, ARRAY_AGG(t.table_number ORDER BY t.table_number) AS table_numbers
        FROM table_reservations r JOIN reservation_tables rt ON rt.reservation_id = r.id
        JOIN tables t ON t.id = rt.table_id AND t.restaurant_id = r.restaurant_id
        WHERE r.restaurant_id = $1 AND (r.ends_at > now() - interval '1 day' OR r.waiting_since IS NOT NULL)
          AND NOT EXISTS (SELECT 1 FROM reservation_tables own_rt LEFT JOIN tables own_t ON own_t.id = own_rt.table_id AND own_t.restaurant_id = r.restaurant_id WHERE own_rt.reservation_id = r.id AND own_t.assigned_waiter_id IS DISTINCT FROM $2)
        GROUP BY r.id ORDER BY r.starts_at`, [staff.restaurantId, staff.userId]);
      const audit = await query(`SELECT e.id, e.created_at, e.operation AS action, e.reason, e.table_ids::text AS scope,
        COALESCE(s.name, CASE WHEN e.metadata ? 'authenticated_actor_user_id' THEN 'Soporte Teburu' END) AS actor_name
        FROM table_operation_events e LEFT JOIN staff s ON s.user_id = e.actor_staff_id AND s.restaurant_id = e.restaurant_id
        WHERE e.restaurant_id = $1 AND cardinality(e.table_ids) > 0 AND NOT EXISTS (
          SELECT 1 FROM unnest(e.table_ids) AS owned(id) LEFT JOIN tables t ON t.id = owned.id AND t.restaurant_id = e.restaurant_id
          WHERE t.assigned_waiter_id IS DISTINCT FROM $2
        ) ORDER BY e.created_at DESC LIMIT 100`, [staff.restaurantId, staff.userId]);
      const available = await query(`SELECT id, table_number, capacity, status, current_session_id, assigned_waiter_id FROM tables WHERE restaurant_id = $1 AND assigned_waiter_id = $2 ORDER BY table_number`, [staff.restaurantId, staff.userId]);
      return NextResponse.json({ success: true, data: { reservations: reservations.rows, tables: available.rows, waiters: [], audit_events: audit.rows, notifications: [] } });
    } catch {
      return NextResponse.json({ error: 'No se pudieron cargar las reservas.' }, { status: 500 });
    }
  }
  let client;
  try {
    client = await getPoolClient();
    await client.query('BEGIN');
    await evaluateReservationLifecycle(client, staff.restaurantId);
    const [tables, waiters, reservations, audit] = await Promise.all([
      query(`SELECT t.id, t.table_number, t.capacity, t.status, t.needs_attention, t.current_session_id, t.access_code AS session_access_code, t.assigned_waiter_id,
        json_build_object('user_id', w.user_id, 'name', w.name) AS assigned_waiter,
        ARRAY(SELECT gt.table_number FROM tables gt WHERE gt.current_session_id = t.current_session_id AND gt.restaurant_id = t.restaurant_id ORDER BY gt.table_number) AS group_table_numbers,
        (SELECT count(*)::int FROM order_items oi JOIN orders o ON o.id = oi.order_id AND o.restaurant_id = oi.restaurant_id WHERE o.session_id = t.current_session_id AND o.restaurant_id = t.restaurant_id AND oi.delivered_at IS NULL AND o.status NOT IN ('delivered','cancelled')) AS pending_order_count,
        (SELECT COALESCE(json_agg(oi.id), '[]'::json) FROM order_items oi JOIN orders o ON o.id = oi.order_id AND o.restaurant_id = oi.restaurant_id WHERE o.session_id = t.current_session_id AND o.restaurant_id = t.restaurant_id AND oi.delivered_at IS NULL AND o.status NOT IN ('delivered','cancelled')) AS pending_order_item_ids,
        (SELECT json_build_object('id', r.id, 'customer_name', r.customer_name, 'starts_at', r.starts_at, 'ends_at', r.ends_at, 'party_size', r.party_size, 'status', r.status) FROM table_reservations r JOIN reservation_tables rt ON rt.reservation_id = r.id WHERE rt.table_id = t.id AND r.restaurant_id = t.restaurant_id AND r.status IN ('pending','confirmed','arrived') AND (r.ends_at > now() OR r.waiting_since IS NOT NULL) ORDER BY r.starts_at LIMIT 1) AS reservation
        FROM tables t LEFT JOIN staff w ON w.user_id = t.assigned_waiter_id AND w.restaurant_id = t.restaurant_id WHERE t.restaurant_id = $1 ORDER BY t.table_number`, [staff.restaurantId]),
      query(`SELECT user_id, name FROM staff WHERE restaurant_id = $1 AND role = 'waiter' ORDER BY name`, [staff.restaurantId]),
      query(`SELECT r.id, r.customer_name, r.customer_contact, r.access_code, r.party_size, r.starts_at, r.ends_at, r.status, r.waiting_since, EXISTS (SELECT 1 FROM table_reservations waiting JOIN reservation_tables wrt ON wrt.reservation_id = waiting.id JOIN reservation_tables current_rt ON current_rt.table_id = wrt.table_id WHERE current_rt.reservation_id = r.id AND waiting.restaurant_id = r.restaurant_id AND waiting.id <> r.id AND waiting.status = 'arrived' AND waiting.waiting_since IS NOT NULL AND waiting.starts_at < r.starts_at) AS waiting_conflict, r.notes, to_char(r.starts_at AT TIME ZONE (SELECT reservation_timezone FROM restaurant_settings WHERE restaurant_id = r.restaurant_id), 'YYYY-MM-DD"T"HH24:MI') AS starts_at_local, to_char(r.ends_at AT TIME ZONE (SELECT reservation_timezone FROM restaurant_settings WHERE restaurant_id = r.restaurant_id), 'YYYY-MM-DD"T"HH24:MI') AS ends_at_local, ARRAY_AGG(t.table_number ORDER BY t.table_number) AS table_numbers FROM table_reservations r JOIN reservation_tables rt ON rt.reservation_id = r.id JOIN tables t ON t.id = rt.table_id WHERE r.restaurant_id = $1 AND (r.ends_at > now() - interval '1 day' OR r.waiting_since IS NOT NULL) GROUP BY r.id ORDER BY r.starts_at`, [staff.restaurantId]),
      query(`SELECT e.id, e.created_at, e.operation AS action, e.reason, e.table_ids::text AS scope,
        COALESCE(s.name, CASE WHEN e.metadata ? 'authenticated_actor_user_id' THEN 'Soporte Teburu' END) AS actor_name
        FROM table_operation_events e
        LEFT JOIN staff s ON s.user_id = e.actor_staff_id AND s.restaurant_id = e.restaurant_id
        WHERE e.restaurant_id = $1 ORDER BY e.created_at DESC LIMIT 100`, [staff.restaurantId]),
    ]);
    const activeGroups = await getOperationalProjection(client, staff.restaurantId);
    const warnings = await client.query(`SELECT w.id, w.reservation_id, w.table_ids, w.kind, w.created_at FROM table_reservation_warnings w WHERE w.restaurant_id = $1 AND w.acknowledged_at IS NULL ORDER BY w.created_at DESC`, [staff.restaurantId]);
    await client.query('COMMIT');
    return NextResponse.json({ success: true, data: { tables: tables.rows, active_groups: activeGroups, waiters: waiters.rows, reservations: reservations.rows, audit_events: audit.rows, warnings: warnings.rows, notifications: [] } });
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => undefined);
    console.error('Table operations overview error:', error);
    return NextResponse.json({ error: 'No se pudo cargar la operación de mesas' }, { status: 500 });
  } finally { client?.release(); }
}
