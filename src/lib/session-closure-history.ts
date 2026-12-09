// The legacy close operation recorded approved line IDs and set their delivery timestamps.
export const legacyClosureEvidenceSql = `
  CROSS JOIN LATERAL (
    SELECT CASE WHEN e.operation = 'force_close' AND e.result = 'success'
        AND NOT (e.metadata ? 'pending_items')
        AND jsonb_typeof(e.metadata -> 'approved_order_item_ids') = 'array'
      THEN e.metadata -> 'approved_order_item_ids' ELSE '[]'::jsonb END AS approved_ids
  ) evidence
  LEFT JOIN LATERAL (
    SELECT jsonb_agg(jsonb_build_object(
      'order_item_id', oi.id, 'item_name', COALESCE(NULLIF(oi.item_name, ''), mi.name),
      'pending_quantity', oi.quantity
    ) ORDER BY oi.id) AS pending_items
    FROM orders o JOIN order_items oi ON oi.order_id = o.id AND oi.restaurant_id = o.restaurant_id
    LEFT JOIN menu_items mi ON mi.id = oi.menu_item_id AND mi.restaurant_id = oi.restaurant_id
    WHERE o.session_id = e.session_id AND o.restaurant_id = e.restaurant_id
      AND evidence.approved_ids ? oi.id::text
  ) legacy_balance ON jsonb_array_length(evidence.approved_ids) > 0
`;

export const historicalClosurePendingItemsSql =
  `COALESCE(e.metadata -> 'pending_items', legacy_balance.pending_items, '[]'::jsonb)`;
