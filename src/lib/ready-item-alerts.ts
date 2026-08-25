import type { StaffSession } from '@/lib/auth';

/**
 * A transient waiter alert reconstructed from a ready, undelivered order item.
 * It intentionally has no persisted notification id: order_item_id is the
 * stable de-duplication key while the waiter panel is open.
 */
export type ReadyItemAlert = {
  order_item_id: string;
  order_id: string;
  table_number: number;
  item_name: string;
  waiter_id: string;
  ready_at: string | null;
};

/**
 * Admins may inspect operational alerts. A waiter may only receive alerts for
 * their current assignment; ownership is re-evaluated whenever the projection
 * is loaded, so a reassigned table follows its new waiter.
 */
export function canReceiveReadyItemAlert(staff: Pick<StaffSession, 'role' | 'userId'>, alert: Pick<ReadyItemAlert, 'waiter_id'>) {
  return staff.role === 'admin' || alert.waiter_id === staff.userId;
}
