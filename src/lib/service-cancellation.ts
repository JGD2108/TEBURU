import type { PoolClient } from 'pg';
import type { StaffSession } from '@/lib/auth';
import { recordServiceEvent, ServiceError, serviceItemColumns, type ServiceItem } from '@/lib/deliveries';

/** Cancel from a current, locked line without modifying its original order or deliveries. */
export async function cancelServiceItem(
  client: PoolClient,
  staff: StaffSession,
  current: ServiceItem,
  quantity: number,
  reason: string,
  operationId: string,
  occurredAt: Date,
) {
  if (quantity > current.pending_quantity) {
    throw new ServiceError(409, 'La cantidad supera las unidades pendientes');
  }

  const preparingQuantityRemoved = Math.min(quantity, current.preparing_quantity);
  const readyQuantityRemoved = quantity - preparingQuantityRemoved;
  const cancelledQuantity = current.cancelled_quantity + quantity;
  const status = cancelledQuantity === current.quantity
    ? 'cancelled'
    : preparingQuantityRemoved === current.preparing_quantity ? 'ready' : current.kitchen_status;

  const { rows: [item] } = await client.query<ServiceItem>(
    `UPDATE order_items oi
     SET kitchen_status = $1, cancelled_quantity = $2, ready_quantity = ready_quantity - $3,
         version = version + 1
     WHERE oi.id = $4 AND oi.restaurant_id = $5
     RETURNING ${serviceItemColumns}`,
    [status, cancelledQuantity, readyQuantityRemoved, current.id, staff.restaurantId],
  );
  await recordServiceEvent(client, staff, {
    item, eventType: 'item_cancelled', fromStatus: current.kitchen_status, toStatus: item.kitchen_status, occurredAt,
    metadata: {
      operation_id: operationId,
      quantity,
      reason,
      preparing_quantity_removed: preparingQuantityRemoved,
      ready_quantity_removed: readyQuantityRemoved,
      previous_cancelled_quantity: current.cancelled_quantity,
      cancelled_quantity: item.cancelled_quantity,
    },
  });
  return item;
}
