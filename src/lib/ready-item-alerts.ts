import type { StaffSession } from '@/lib/auth';

export type ReadyItemAlert = {
  session_id: string;
  order_item_id: string;
  order_id: string;
  table_number: number;
  item_name: string;
  waiter_id: string | null;
  ready_at: string | null;
  service_course_name: string;
  servable_quantity: number;
  pending_quantity: number;
  assignment_revision: string;
  version: number;
};

export function canReceiveReadyItemAlert(staff: Pick<StaffSession, 'role' | 'userId'>, alert: Pick<ReadyItemAlert, 'waiter_id'>) {
  return staff.role === 'admin' || alert.waiter_id === staff.userId;
}
