-- Older confirmations were order-wide. Keep their event and attach a line-level
-- confirmation to each served line in an open visit so it can be corrected.
INSERT INTO order_events (order_id, order_item_id, actor_staff_id, event_type, metadata, created_at)
SELECT o.id, oi.id, original.actor_staff_id, 'item_delivered',
  jsonb_build_object(
    'quantity', oi.served_quantity,
    'legacy_backfill', true,
    'legacy_order_event_id', original.id,
    'legacy_confirmation_at', COALESCE(oi.delivered_at, original.created_at),
    'authenticated_actor_user_id', original.actor_staff_id
  ),
  COALESCE(oi.delivered_at, original.created_at, statement_timestamp())
FROM order_items oi
JOIN orders o ON o.id = oi.order_id AND o.restaurant_id = oi.restaurant_id
JOIN sessions s ON s.id = o.session_id AND s.restaurant_id = oi.restaurant_id
LEFT JOIN LATERAL (
  SELECT e.id, e.actor_staff_id, e.created_at
  FROM order_events e
  WHERE e.order_id = o.id AND e.event_type = 'order_delivered'
  ORDER BY e.created_at DESC, e.id
  LIMIT 1
) original ON true
WHERE s.status = 'active' AND oi.served_quantity > 0
  AND NOT EXISTS (
    SELECT 1 FROM order_events e
    WHERE e.order_id = o.id AND e.order_item_id = oi.id AND e.event_type = 'item_delivered'
  );
