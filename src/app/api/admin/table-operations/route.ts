import { NextResponse } from 'next/server';
import { getPoolClient, query } from '@/lib/db';
import { isAuthorizationFailure, requireRole } from '@/lib/auth';
import { recordReservationWarnings } from '@/lib/table-operations';
import { getOperationalProjection } from '@/lib/operational-projection';
import { historicalClosurePendingItemsSql, legacyClosureEvidenceSql } from '@/lib/session-closure-history';

const reservationColumns = `
  r.id, r.customer_name, r.customer_contact, r.access_code, r.party_size, r.starts_at, r.ends_at,
  r.status, r.waiting_since, r.notes, r.uses_default_duration,
  COALESCE(GREATEST(r.party_size - seating.reservation_guest_limit, 0), 0) AS active_waiting_count,
  COALESCE(settings.reservation_timezone, 'America/Bogota') AS reservation_timezone,
  to_char(r.starts_at AT TIME ZONE COALESCE(settings.reservation_timezone, 'America/Bogota'), 'YYYY-MM-DD"T"HH24:MI') AS starts_at_local,
  to_char(r.ends_at AT TIME ZONE COALESCE(settings.reservation_timezone, 'America/Bogota'), 'YYYY-MM-DD"T"HH24:MI') AS ends_at_local,
  (
    r.status IN ('pending','confirmed','arrived') AND r.ends_at > now() AND EXISTS (
      SELECT 1 FROM reservation_tables current_rt
      JOIN reservation_tables other_rt ON other_rt.table_id = current_rt.table_id
      JOIN table_reservations other ON other.id = other_rt.reservation_id AND other.restaurant_id = r.restaurant_id
      WHERE current_rt.reservation_id = r.id AND other.id <> r.id
        AND other.status IN ('pending','confirmed','arrived') AND other.ends_at > now()
        AND other.starts_at - COALESCE(settings.reservation_early_open_minutes, 15) * interval '1 minute' < r.ends_at
        AND r.starts_at - COALESCE(settings.reservation_early_open_minutes, 15) * interval '1 minute' < other.ends_at
    )
  ) AS scheduled_conflict,
  EXISTS (
    SELECT 1 FROM reservation_tables current_rt
    JOIN reservation_tables earlier_rt ON earlier_rt.table_id = current_rt.table_id
    JOIN table_reservations earlier ON earlier.id = earlier_rt.reservation_id AND earlier.restaurant_id = r.restaurant_id
    WHERE current_rt.reservation_id = r.id AND earlier.status = 'arrived'
      AND earlier.waiting_since IS NOT NULL AND earlier.starts_at < r.starts_at
  ) AS waiting_conflict,
  EXISTS (
    SELECT 1 FROM table_operation_events e
    WHERE e.reservation_id = r.id AND e.restaurant_id = r.restaurant_id
      AND (e.operation = 'open' OR (e.operation = 'reservation_arrived' AND e.session_id IS NOT NULL))
  ) AS session_opened`;

const activeReservationSeating = `
  LEFT JOIN LATERAL (
    SELECT s.id, s.reservation_guest_limit FROM table_operation_events e
    JOIN sessions s ON s.id = e.session_id AND s.restaurant_id = e.restaurant_id AND s.status = 'active'
    WHERE e.reservation_id = r.id AND e.restaurant_id = r.restaurant_id AND e.result = 'success'
      AND e.operation IN ('open', 'reservation_arrived')
    LIMIT 1
  ) seating ON true`;

const auditAction = `CASE WHEN e.operation = 'reservation_updated' AND e.metadata->>'action' = 'add_session_tables'
  THEN 'Mesas añadidas a la sesión' ELSE e.operation END`;

export async function GET(request: Request) {
  const staff = await requireRole(request, 'admin', 'waiter');
  if (isAuthorizationFailure(staff)) return staff;
  if (staff.role === 'waiter') {
    try {
      const reservations = await query(`SELECT ${reservationColumns}, ARRAY_AGG(t.table_number ORDER BY t.table_number) AS table_numbers
        FROM table_reservations r JOIN reservation_tables rt ON rt.reservation_id = r.id
        JOIN tables t ON t.id = rt.table_id AND t.restaurant_id = r.restaurant_id
        LEFT JOIN restaurant_settings settings ON settings.restaurant_id = r.restaurant_id
        ${activeReservationSeating}
        WHERE r.restaurant_id = $1 AND (r.ends_at > now() - interval '1 day' OR r.waiting_since IS NOT NULL OR seating.id IS NOT NULL)
          AND NOT EXISTS (SELECT 1 FROM reservation_tables own_rt LEFT JOIN tables own_t ON own_t.id = own_rt.table_id AND own_t.restaurant_id = r.restaurant_id WHERE own_rt.reservation_id = r.id AND own_t.assigned_waiter_id IS DISTINCT FROM $2)
        GROUP BY r.id, seating.reservation_guest_limit, settings.reservation_timezone, settings.reservation_early_open_minutes
        ORDER BY r.starts_at`, [staff.restaurantId, staff.userId]);
      const audit = await query(`SELECT e.id, e.created_at, ${auditAction} AS action, e.reason, e.table_ids::text AS scope,
        e.metadata ->> 'source' AS source, e.metadata ->> 'actual_arrival_at' AS actual_arrival_at,
        (SELECT reservation_timezone FROM restaurant_settings WHERE restaurant_id = e.restaurant_id) AS reservation_timezone,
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
    await recordReservationWarnings(client, staff.restaurantId);
    const [tables, waiters, reservations, audit] = await Promise.all([
      query(`SELECT t.id, t.table_number, t.capacity, t.status, t.needs_attention, t.current_session_id, t.access_code AS session_access_code, t.assigned_waiter_id,
        json_build_object('user_id', w.user_id, 'name', w.name) AS assigned_waiter,
        ARRAY(SELECT gt.table_number FROM tables gt WHERE gt.current_session_id = t.current_session_id AND gt.restaurant_id = t.restaurant_id ORDER BY gt.table_number) AS group_table_numbers,
        t.current_session_id AS group_id,
        visit.pending_revision,
        COALESCE(balance.pending_count, 0) AS pending_order_count,
        COALESCE(balance.pending_items, '[]'::json) AS pending_items,
        (SELECT json_build_object('id', r.id, 'customer_name', r.customer_name, 'starts_at', r.starts_at, 'ends_at', r.ends_at,
            'party_size', r.party_size, 'status', r.status, 'reservation_timezone', COALESCE(settings.reservation_timezone, 'America/Bogota'))
          FROM table_reservations r JOIN reservation_tables rt ON rt.reservation_id = r.id
          LEFT JOIN restaurant_settings settings ON settings.restaurant_id = r.restaurant_id
          WHERE rt.table_id = t.id AND r.restaurant_id = t.restaurant_id AND r.status IN ('pending','confirmed','arrived')
            AND (r.ends_at > now() OR r.waiting_since IS NOT NULL) ORDER BY r.starts_at LIMIT 1) AS reservation
        FROM tables t
        LEFT JOIN staff w ON w.user_id = t.assigned_waiter_id AND w.restaurant_id = t.restaurant_id
        LEFT JOIN sessions visit ON visit.id = t.current_session_id AND visit.restaurant_id = t.restaurant_id
        LEFT JOIN LATERAL (
          SELECT sum(oi.pending_quantity)::int AS pending_count,
            json_agg(json_build_object(
              'order_item_id', oi.id, 'item_name', COALESCE(NULLIF(oi.item_name, ''), mi.name),
              'pending_quantity', oi.pending_quantity
            ) ORDER BY oi.id) AS pending_items
          FROM orders o JOIN order_items oi ON oi.order_id = o.id AND oi.restaurant_id = o.restaurant_id
          LEFT JOIN menu_items mi ON mi.id = oi.menu_item_id AND mi.restaurant_id = oi.restaurant_id
          WHERE o.session_id = visit.id AND o.restaurant_id = visit.restaurant_id AND oi.pending_quantity > 0
        ) balance ON true
        WHERE t.restaurant_id = $1 ORDER BY t.table_number`, [staff.restaurantId]),
      query(`SELECT user_id, name FROM staff WHERE restaurant_id = $1 AND role = 'waiter' ORDER BY name`, [staff.restaurantId]),
      query(`SELECT ${reservationColumns}, ARRAY_AGG(t.table_number ORDER BY t.table_number) AS table_numbers
        FROM table_reservations r JOIN reservation_tables rt ON rt.reservation_id = r.id
        JOIN tables t ON t.id = rt.table_id AND t.restaurant_id = r.restaurant_id
        LEFT JOIN restaurant_settings settings ON settings.restaurant_id = r.restaurant_id
        ${activeReservationSeating}
        WHERE r.restaurant_id = $1 AND (r.ends_at > now() - interval '1 day' OR r.waiting_since IS NOT NULL OR seating.id IS NOT NULL)
        GROUP BY r.id, seating.reservation_guest_limit, settings.reservation_timezone, settings.reservation_early_open_minutes
        ORDER BY r.starts_at`, [staff.restaurantId]),
      query(`SELECT e.id, e.created_at, ${auditAction} AS action, e.reason, e.table_ids::text AS scope,
        CASE WHEN e.operation = 'force_close' AND e.result = 'success' THEN ${historicalClosurePendingItemsSql} END AS pending_items,
        e.metadata ->> 'source' AS source, e.metadata ->> 'actual_arrival_at' AS actual_arrival_at,
        (SELECT reservation_timezone FROM restaurant_settings WHERE restaurant_id = e.restaurant_id) AS reservation_timezone,
        COALESCE(s.name, CASE WHEN e.metadata ? 'authenticated_actor_user_id' THEN 'Soporte Teburu' END) AS actor_name
        FROM table_operation_events e
        ${legacyClosureEvidenceSql}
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
