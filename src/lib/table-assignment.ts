import type { PoolClient } from 'pg';
import type { StaffSession } from '@/lib/auth';
import { assignGroup } from '@/lib/table-operations';
import { TableOperationError } from '@/lib/table-operations-types';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type TableForAssignment = {
  id: string;
  table_number: number;
  current_session_id: string | null;
  assigned_waiter_id: string | null;
};

export class TableAssignmentError extends Error {
  constructor(public readonly code: 'INVALID_TABLE' | 'TABLE_NOT_FOUND' | 'TABLE_ASSIGNED_TO_ANOTHER_WAITER') {
    super(code);
  }
}

export function normalizeTableId(value: unknown): string {
  if (typeof value !== 'string' || !uuid.test(value)) throw new TableAssignmentError('INVALID_TABLE');
  return value;
}

/**
 * Assigns every table in the target's active group while holding their row locks.
 * A waiter can only claim a group that is entirely unassigned or already theirs.
 */
export async function assignTableToWaiter(client: PoolClient, staff: StaffSession, tableId: string) {
  try {
    const result = await assignGroup(client, staff, tableId, staff.userId);
    return {
      alreadyAssigned: result.idempotent,
      sessionId: result.session_id,
      tableIds: result.table_ids,
      tableNumbers: result.table_numbers,
    };
  } catch (error) {
    if (error instanceof TableOperationError) {
      const code = error.code === 'TABLE_NOT_FOUND' ? 'TABLE_NOT_FOUND'
        : error.code === 'FORBIDDEN' ? 'TABLE_ASSIGNED_TO_ANOTHER_WAITER' : 'INVALID_TABLE';
      throw new TableAssignmentError(code);
    }
    throw error;
  }
  /*
  const { rows: tables } = await client.query<TableForAssignment>(
    `WITH target AS (
       SELECT current_session_id
       FROM tables
       WHERE id = $1 AND restaurant_id = $2
     )
     SELECT t.id, t.table_number, t.current_session_id, t.assigned_waiter_id
     FROM tables t
     WHERE t.restaurant_id = $2
       AND (
         t.id = $1
         OR (
           (SELECT current_session_id FROM target) IS NOT NULL
           AND t.current_session_id = (SELECT current_session_id FROM target)
         )
       )
     ORDER BY t.id
     FOR UPDATE`,
    [tableId, staff.restaurantId]
  );

  if (!tables.length) throw new TableAssignmentError('TABLE_NOT_FOUND');
  if (tables.some((table) => table.assigned_waiter_id !== null && table.assigned_waiter_id !== staff.userId)) {
    throw new TableAssignmentError('TABLE_ASSIGNED_TO_ANOTHER_WAITER');
  }

  const sessionId = tables[0].current_session_id;
  const alreadyAssigned = tables.every((table) => table.assigned_waiter_id === staff.userId);

  await client.query(
    `UPDATE tables
     SET assigned_waiter_id = $1
     WHERE id = ANY($2::uuid[]) AND restaurant_id = $3`,
    [staff.userId, tables.map((table) => table.id), staff.restaurantId]
  );

  if (sessionId) {
    // Lock the active session too, so its responsible waiter changes atomically with the group.
    const session = await client.query<{ id: string }>(
      `SELECT id FROM sessions
       WHERE id = $1 AND restaurant_id = $2 AND status = 'active'
       FOR UPDATE`,
      [sessionId, staff.restaurantId]
    );
    if (session.rowCount) {
      await client.query(
        `UPDATE sessions SET waiter_id = $1 WHERE id = $2 AND restaurant_id = $3`,
        [staff.userId, sessionId, staff.restaurantId]
      );
    }
  }

  return {
    alreadyAssigned,
    sessionId,
    tableIds: tables.map((table) => table.id),
    tableNumbers: tables.map((table) => table.table_number).sort((left, right) => left - right),
  };
  */
}
