export const correctionEventsForDeliverySql = `
  adjustment.order_id = delivery.order_id AND adjustment.order_item_id = delivery.order_item_id
  AND adjustment.event_type = 'item_delivery_corrected'
  AND adjustment.metadata->>'delivery_event_id' = delivery.id::text
`;

export const correctedDeliveryQuantitySql = `COALESCE(SUM((adjustment.metadata->>'quantity')::int)::int, 0)`;

export const correctableDeliveryQuantitySql = `
  LEAST(oi.served_quantity, GREATEST(0, (delivery.metadata->>'quantity')::int - adjustments.quantity))
`;
