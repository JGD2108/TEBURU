import type { PendingServiceItem } from '@/lib/deliveries';

export const tableOperationNames = [
  'assign', 'reassign', 'unassign', 'open', 'qr_open', 'code_regenerated',
  'reservation_created', 'reservation_updated', 'reservation_cancelled', 'close', 'force_close', 'bulk',
] as const;
export type TableOperationName = (typeof tableOperationNames)[number];

export type ReservationStatus = 'pending' | 'confirmed' | 'arrived' | 'cancelled' | 'completed' | 'no_show';
export type ReservationAction = 'confirm' | 'arrive' | 'cancel' | 'no_show' | 'release' | 'reschedule';
export type TableOperationAction = 'assign' | 'unassign' | 'open' | 'regenerate_code' | 'close' | 'force_close';

export type ReservationInput = {
  customer_name: string;
  customer_contact?: string | null;
  party_size: number;
  starts_at: string;
  ends_at?: string;
  duration_minutes?: number | null;
  table_ids: string[];
  status?: Extract<ReservationStatus, 'pending' | 'confirmed'>;
  notes?: string | null;
};

export type TableOperationInput = {
  action: TableOperationAction;
  table_id?: string;
  table_ids?: string[];
  waiter_id?: string | null;
  reason?: string;
  session_id?: string;
  operation_id?: string;
  pending_revision?: string;
  assignment_revision?: string;
  closure_targets?: ClosureTarget[];
};

export type ClosureTarget = {
  session_id: string;
  table_ids: string[];
  pending_revision?: string;
  assignment_revision?: string;
};

export type ClosureBalance = Required<Omit<ClosureTarget, 'assignment_revision'>> & {
  table_numbers: number[];
  pending_items: PendingServiceItem[];
};

export class TableOperationError extends Error {
  constructor(
    public readonly code: 'INVALID_INPUT' | 'TABLE_NOT_FOUND' | 'FORBIDDEN' | 'INVALID_WAITER' | 'GROUP_CONFLICT' | 'TABLE_UNAVAILABLE' | 'RESERVATION_ACTIVE' | 'PENDING_ITEMS' | 'FORCE_CLOSE_APPROVAL_REQUIRED' | 'SESSION_NOT_FOUND' | 'SESSION_CLOSED' | 'RESERVATION_CONFLICT' | 'RESERVATION_NOT_FOUND' | 'RESERVATION_STATE_INVALID' | 'ACCESS_RATE_LIMITED',
    message?: string,
    public readonly closures?: ClosureBalance[],
  ) {
    super(message ?? code);
  }
}
