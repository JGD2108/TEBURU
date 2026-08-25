import { randomInt } from 'node:crypto';
import type { PoolClient } from 'pg';
import type { StaffSession } from '@/lib/auth';
import { openTables } from '@/lib/table-operations';
import { TableOperationError } from '@/lib/table-operations-types';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type TableForActivation = {
  id: string;
  table_number: number;
  status: string;
  current_session_id: string | null;
  assigned_waiter_id: string | null;
};

export class TableActivationError extends Error {
  constructor(public readonly code: 'INVALID_TABLES' | 'FORBIDDEN_TABLE' | 'TABLE_UNAVAILABLE' | 'MIXED_WAITERS' | 'CODE_GENERATION_FAILED') {
    super(code);
  }
}

export function normalizeTableIds(value: unknown): string[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 20) throw new TableActivationError('INVALID_TABLES');
  const ids = [...new Set(value)];
  if (!ids.every((id) => typeof id === 'string' && uuid.test(id))) throw new TableActivationError('INVALID_TABLES');
  return ids;
}

function newAccessCode() {
  return randomInt(0, 1_000_000).toString().padStart(6, '0');
}

export async function activateTables(client: PoolClient, staff: StaffSession, tableIds: string[]) {
  try {
    const result = await openTables(client, staff, tableIds, 'staff');
    return { sessionId: result.session_id, pin: result.code, tables: result.tables };
  } catch (error) {
    if (error instanceof TableOperationError) {
      const code = error.code === 'FORBIDDEN' ? 'FORBIDDEN_TABLE'
        : error.code === 'TABLE_UNAVAILABLE' || error.code === 'RESERVATION_ACTIVE' ? 'TABLE_UNAVAILABLE'
        : error.code === 'GROUP_CONFLICT' ? 'MIXED_WAITERS' : 'INVALID_TABLES';
      throw new TableActivationError(code);
    }
    throw error;
  }
  /* Legacy implementation retained below only for source-history context. */
  /*
  const { rows: tables } = await client.query<TableForActivation>(
    `SELECT id, table_number, status, current_session_id, assigned_waiter_id
     FROM tables WHERE id = ANY($1::uuid[]) AND restaurant_id = $2 ORDER BY table_number FOR UPDATE`,
    [tableIds, staff.restaurantId]
  );

  if (tables.length !== tableIds.length) throw new TableActivationError('INVALID_TABLES');
  if (staff.role === 'waiter' && tables.some((table) => table.assigned_waiter_id !== staff.userId)) {
    throw new TableActivationError('FORBIDDEN_TABLE');
  }
  if (tables.some((table) => table.status !== 'available' || table.current_session_id !== null)) {
    throw new TableActivationError('TABLE_UNAVAILABLE');
  }

  const waiterIds = new Set(tables.map((table) => table.assigned_waiter_id));
  if (waiterIds.size !== 1) throw new TableActivationError('MIXED_WAITERS');

  const primary = tables[0];
  const waiterId = primary.assigned_waiter_id;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const pin = newAccessCode();
    try {
      const created = await client.query<{ id: string }>(
        `INSERT INTO sessions (restaurant_id, table_id, status, code, waiter_id)
         VALUES ($1, $2, 'active', $3, $4) RETURNING id`,
        [staff.restaurantId, primary.id, pin, waiterId]
      );
      const sessionId = created.rows[0].id;
      await client.query(
        `INSERT INTO session_tables (session_id, table_id, is_primary)
         SELECT $1, unnest($2::uuid[]), unnest($3::boolean[])`,
        [sessionId, tables.map((table) => table.id), tables.map((table) => table.id === primary.id)]
      );
      await client.query(
        `UPDATE tables
         SET status = 'occupied', current_session_id = $1, access_code = $2, needs_attention = false
         WHERE id = ANY($3::uuid[]) AND restaurant_id = $4`,
        [sessionId, pin, tables.map((table) => table.id), staff.restaurantId]
      );
      return { sessionId, pin, tables };
    } catch (error) {
      if ((error as { code?: string }).code !== '23505') throw error;
    }
  }
  throw new TableActivationError('CODE_GENERATION_FAILED');
  */
}
