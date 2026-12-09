import type { PoolClient } from 'pg';
import type { StaffSession } from '@/lib/auth';
import {
  assertAssignmentRevision, assertServiceActor, getPendingServiceItems, isServiceRevision, lockDeliverySessions,
  readServiceReceipt, staffMayAccessLockedSession, writeServiceReceipt, type ServiceReceiptKey,
} from '@/lib/deliveries';
import { parseUuid, parseUuidList, recordTableOperation } from '@/lib/table-operations';
import { TableOperationError, type ClosureBalance, type ClosureTarget } from '@/lib/table-operations-types';

type ClosureReceipt = ClosureBalance & { force_closed: boolean; reason: string | null };

type ClosureAttempt = {
  targets: ClosureTarget[];
  operationId: string;
  action: 'close' | 'force_close';
  reason: string | null;
};

export function parseClosureAttempt(input: {
  closure_targets?: unknown;
  table_id?: unknown;
  table_ids?: unknown;
  session_id?: unknown;
  operation_id?: unknown;
  pending_revision?: unknown;
  assignment_revision?: unknown;
  reason?: unknown;
}, action: ClosureAttempt['action']): ClosureAttempt {
  const operationId = parseUuid(input.operation_id, 'operation_id').toLowerCase();
  const reason = action === 'force_close' && typeof input.reason === 'string' ? input.reason.trim() : null;
  if (action === 'force_close' && !reason) {
    throw new TableOperationError('INVALID_INPUT', 'Indica el motivo del cierre forzado.');
  }
  const rawTargets = input.closure_targets ?? [{
    session_id: input.session_id,
    table_ids: input.table_ids ?? [input.table_id],
    pending_revision: input.pending_revision,
    assignment_revision: input.assignment_revision,
  }];
  if (!Array.isArray(rawTargets) || !rawTargets.length || rawTargets.length > 20) {
    throw new TableOperationError('INVALID_INPUT', 'Selecciona las sesiones que vas a cerrar.');
  }

  const targets = rawTargets.map((target): ClosureTarget => {
    if (!target || typeof target !== 'object') throw new TableOperationError('INVALID_INPUT');
    const { session_id, table_ids, pending_revision, assignment_revision } = target;
    return {
      session_id: parseUuid(session_id, 'session_id').toLowerCase(),
      table_ids: [...new Set(parseUuidList(table_ids).map((id) => id.toLowerCase()))].sort(),
      ...(action === 'force_close' && isServiceRevision(pending_revision) ? { pending_revision } : {}),
      ...(action === 'close' && isServiceRevision(assignment_revision) ? { assignment_revision } : {}),
    };
  }).sort((left, right) => left.session_id.localeCompare(right.session_id));
  const tableIds = targets.flatMap((target) => target.table_ids);
  if (tableIds.length > 20 || new Set(tableIds).size !== tableIds.length ||
      new Set(targets.map((target) => target.session_id)).size !== targets.length) {
    throw new TableOperationError('INVALID_INPUT');
  }

  return { targets, operationId, action, reason };
}

/** Call inside the transaction that owns the response and every closing write. */
export async function closeGroups(client: PoolClient, staff: StaffSession, attempt: ClosureAttempt) {
  const { action, operationId, reason, targets } = attempt;
  const force = action === 'force_close';
  if (force && staff.role !== 'admin') throw new TableOperationError('FORBIDDEN');
  await assertServiceActor(client, staff);
  const { restaurantId } = staff;
  const sessions = await lockDeliverySessions(client, restaurantId, targets.map((target) => target.session_id));
  const receipts = new Map<string, ClosureReceipt>();
  const balances: { key: ServiceReceiptKey; balance: ClosureBalance }[] = [];
  const conflicts: ClosureBalance[] = [];

  for (const target of targets) {
    const session = sessions.get(target.session_id);
    if (!session) throw new TableOperationError('SESSION_NOT_FOUND');
    if (!staffMayAccessLockedSession(staff, session)) {
      throw new TableOperationError('FORBIDDEN');
    }

    const key = { sessionId: session.id, targetId: session.id, operationId, action, request: { targets, reason } };
    const receipt = await readServiceReceipt<ClosureReceipt>(client, staff, key);
    if (receipt) {
      receipts.set(session.id, receipt);
      continue;
    }

    if (session.status !== 'active' || !session.tables.length) throw new TableOperationError('SESSION_CLOSED');
    if (staff.role === 'waiter') assertAssignmentRevision(session, target.assignment_revision);
    const tableIds = session.tables.map((table) => table.id);
    const historicalTables = await client.query<{ id: string }>(
      'SELECT table_id AS id FROM session_tables WHERE session_id = $1', [session.id],
    );
    if (target.table_ids.some((id) => !tableIds.includes(id)) ||
        historicalTables.rows.some(({ id }) => !tableIds.includes(id))) {
      throw new TableOperationError('GROUP_CONFLICT');
    }

    const pendingItems = await getPendingServiceItems(client, restaurantId, session.id);
    const balance = {
      session_id: session.id, table_ids: tableIds,
      table_numbers: session.tables.map((table) => table.table_number).sort((left, right) => left - right),
      pending_revision: session.pending_revision, pending_items: pendingItems,
    };
    if (force ? target.pending_revision !== balance.pending_revision : pendingItems.length > 0) conflicts.push(balance);
    balances.push({ key, balance });
  }

  if (conflicts.length) {
    throw new TableOperationError(force ? 'FORCE_CLOSE_APPROVAL_REQUIRED' : 'PENDING_ITEMS', undefined, conflicts);
  }

  for (const { key, balance } of balances) {
    const sessionId = balance.session_id;
    await client.query(
      `UPDATE sessions
       SET status = 'closed', ended_at = now(), session_credential_hash = NULL, session_credential_revoked_at = now()
       WHERE id = $1 AND restaurant_id = $2`, [sessionId, restaurantId],
    );
    await client.query(
      'UPDATE guest_access_tokens SET revoked_at = now() WHERE session_id = $1 AND revoked_at IS NULL', [sessionId],
    );
    await client.query(
      `UPDATE bill_splits SET archived_at = now(), updated_at = now()
       WHERE restaurant_id = $1 AND session_id = $2 AND archived_at IS NULL
         AND status IN ('requested', 'acknowledged')`, [restaurantId, sessionId],
    );
    await client.query(
      `UPDATE tables SET status = 'available', current_session_id = NULL, access_code = NULL, needs_attention = false
       WHERE restaurant_id = $1 AND current_session_id = $2`, [restaurantId, sessionId],
    );
    const { rows: [reservation] } = await client.query<{ id: string }>(
      `UPDATE table_reservations r
       SET status = 'completed', released_at = now(), updated_at = now()
       FROM table_operation_events arrival
       WHERE arrival.restaurant_id = $1 AND arrival.session_id = $2
         AND arrival.operation IN ('open', 'reservation_arrived') AND arrival.result = 'success'
         AND r.id = arrival.reservation_id AND r.restaurant_id = arrival.restaurant_id AND r.status = 'arrived'
       RETURNING r.id`, [restaurantId, sessionId],
    );
    await recordTableOperation(client, {
      restaurantId, actorId: staff.userId, operation: action, tableIds: balance.table_ids, sessionId,
      reason, reservationId: reservation?.id,
      metadata: { pending_items: balance.pending_items, pending_revision: balance.pending_revision },
    });
    const receipt = { ...balance, force_closed: force, reason };
    await writeServiceReceipt(client, staff, key, receipt);
    receipts.set(sessionId, receipt);
  }
  return targets.map((target) => receipts.get(target.session_id)!);
}
