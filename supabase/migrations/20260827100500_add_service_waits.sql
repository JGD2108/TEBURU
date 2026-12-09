ALTER TABLE restaurant_settings
  ADD COLUMN service_delay_minutes integer NOT NULL DEFAULT 5 CHECK (service_delay_minutes > 0);

-- One snapshot per order. Its session and order locks serialize updates with quantities and receipts.
CREATE TABLE order_service_waits (
  order_id uuid PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
  state jsonb NOT NULL CHECK (
    jsonb_typeof(state) = 'object' AND state ? 'items' AND state ? 'courses'
    AND jsonb_typeof(state->'items') = 'object' AND jsonb_typeof(state->'courses') = 'object'
  )
);
ALTER TABLE order_service_waits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE order_service_waits FROM PUBLIC, anon, authenticated;

-- Open legacy orders start accruing observed wait at this migration, independent of ready_at.
WITH observation AS (
  SELECT floor(extract(epoch FROM statement_timestamp()) * 1000)::bigint AS since_ms
), pending AS (
  SELECT o.id AS order_id, o.delivery_mode, oi.id AS item_id,
    COALESCE(oi.service_course_id, oi.restaurant_id) AS course_id,
    oi.service_course_order, oi.servable_quantity, oi.pending_quantity
  FROM orders o
  JOIN sessions s ON s.id = o.session_id AND s.restaurant_id = o.restaurant_id
  JOIN order_items oi ON oi.order_id = o.id AND oi.restaurant_id = o.restaurant_id
  WHERE s.status = 'active' AND o.status <> 'cancelled' AND oi.pending_quantity > 0
), courses AS (
  SELECT order_id, course_id, delivery_mode,
    bool_and(servable_quantity = pending_quantity) AS fully_ready,
    row_number() OVER (PARTITION BY order_id ORDER BY service_course_order, course_id) AS position
  FROM pending
  GROUP BY order_id, course_id, service_course_order, delivery_mode
), ready_items AS (
  SELECT p.order_id, jsonb_object_agg(p.item_id, jsonb_build_array(jsonb_build_object(
    'quantity', p.servable_quantity, 'stage', 'ready', 'elapsed_ms', 0,
    'started_at_ms', CASE WHEN c.position = 1 AND (c.delivery_mode = 'as_ready' OR c.fully_ready) THEN obs.since_ms END
  ))) AS items
  FROM pending p
  JOIN courses c ON c.order_id = p.order_id AND c.course_id = p.course_id
  CROSS JOIN observation obs
  WHERE p.servable_quantity > 0
  GROUP BY p.order_id
), eligible_courses AS (
  SELECT c.order_id, jsonb_build_object(c.course_id::text, jsonb_build_object(
    'elapsed_ms', 0, 'started_at_ms', obs.since_ms
  )) AS courses
  FROM courses c CROSS JOIN observation obs
  WHERE c.position = 1 AND c.delivery_mode = 'by_course' AND c.fully_ready
)
INSERT INTO order_service_waits (order_id, state)
SELECT i.order_id, jsonb_build_object('items', i.items, 'courses', COALESCE(c.courses, '{}'::jsonb))
FROM ready_items i LEFT JOIN eligible_courses c USING (order_id);
