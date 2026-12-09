import 'server-only';

// The agenda joins each candidate's planned tables to current occupancy and earlier waits.
// The waiter filter hides source details if any of the group's tables belong to someone else.
export const reservationConflictsJoin = `
  LEFT JOIN LATERAL (
    WITH assigned AS (
      SELECT t.id, t.table_number, t.current_session_id
      FROM reservation_tables rt JOIN tables t ON t.id = rt.table_id AND t.restaurant_id = r.restaurant_id
      WHERE rt.reservation_id = r.id
    ), conflict AS (
      SELECT s.id AS source_session_id, origin.id AS source_reservation_id, a.table_number,
        CASE WHEN now() >= protected.starts_at OR r.waiting_since IS NOT NULL THEN 'occupied_at_window' ELSE 'projected_session' END AS kind,
        projection.ends_at AS projected_until
      FROM assigned a
      JOIN sessions s ON s.id = a.current_session_id AND s.restaurant_id = r.restaurant_id AND s.status IN ('active', 'paying')
      LEFT JOIN LATERAL (
        SELECT prior.id, prior.starts_at, prior.ends_at
        FROM table_operation_events e
        JOIN table_reservations prior ON prior.id = e.reservation_id AND prior.restaurant_id = e.restaurant_id
        WHERE e.restaurant_id = s.restaurant_id AND e.session_id = s.id AND e.result = 'success'
          AND e.operation IN ('open', 'reservation_arrived')
        ORDER BY e.created_at, e.id LIMIT 1
      ) origin ON true
      CROSS JOIN LATERAL (
        SELECT GREATEST(s.started_at, origin.starts_at) + COALESCE(origin.ends_at - origin.starts_at,
          COALESCE(settings.reservation_duration_minutes, 90) * interval '1 minute') AS ends_at
      ) projection
      WHERE origin.id IS DISTINCT FROM r.id
        AND (now() >= protected.starts_at OR r.waiting_since IS NOT NULL OR (
          (origin.id IS NULL OR origin.starts_at < r.starts_at) AND protected.starts_at < projection.ends_at
        ))

      UNION ALL

      SELECT NULL, earlier.id, a.table_number, 'earlier_wait', NULL
      FROM assigned a
      JOIN reservation_tables rt ON rt.table_id = a.id
      JOIN table_reservations earlier ON earlier.id = rt.reservation_id AND earlier.restaurant_id = r.restaurant_id
      WHERE earlier.status = 'arrived' AND earlier.waiting_since IS NOT NULL AND earlier.starts_at < r.starts_at
    ), grouped AS (
      SELECT kind, source_session_id, source_reservation_id, projected_until,
        array_agg(table_number ORDER BY table_number) AS table_numbers
      FROM conflict GROUP BY kind, source_session_id, source_reservation_id, projected_until
    )
    SELECT json_agg(json_build_object(
      'kind', g.kind,
      'table_numbers', g.table_numbers,
      'source_reservation', CASE WHEN visible.details AND source.id IS NOT NULL
        THEN json_build_object('id', source.id, 'customer_name', source.customer_name) END,
      'projected_until', CASE WHEN visible.details AND g.projected_until > now()
        THEN to_char(g.projected_until AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END
    ) ORDER BY g.kind, g.table_numbers, g.source_reservation_id, g.source_session_id) AS reservations,
      bool_or(g.kind = 'earlier_wait') AS waiting_conflict
    FROM grouped g
    LEFT JOIN table_reservations source ON source.id = g.source_reservation_id AND source.restaurant_id = r.restaurant_id
    CROSS JOIN LATERAL (
      SELECT $2::uuid IS NULL OR (
        NOT EXISTS (
          SELECT 1 FROM reservation_tables rt LEFT JOIN tables t ON t.id = rt.table_id AND t.restaurant_id = r.restaurant_id
          WHERE rt.reservation_id = source.id AND t.assigned_waiter_id IS DISTINCT FROM $2
        ) AND NOT EXISTS (
          SELECT 1 FROM tables t WHERE t.current_session_id = g.source_session_id AND t.restaurant_id = r.restaurant_id
            AND t.assigned_waiter_id IS DISTINCT FROM $2
        )
      ) AS details
    ) visible
  ) conflicts ON r.status IN ('pending', 'confirmed', 'arrived')
    AND (r.ends_at > now() OR r.status = 'arrived') AND opening.opened IS NULL`;
