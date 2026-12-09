import { NextResponse } from 'next/server';
import { ServiceError } from '@/lib/deliveries';
import { getPoolClient } from '@/lib/db';
import { isAuthorizationFailure, requireRole } from '@/lib/auth';
import { assignGroup, openTables, parseUuid, parseUuidList, regenerateCode, runOncePerTableGroup } from '@/lib/table-operations';
import { closeGroups, parseClosureAttempt } from '@/lib/session-closure';
import { tableOperationFailure } from '@/lib/table-operation-response';
import { TableOperationError, type TableOperationInput } from '@/lib/table-operations-types';

/** Shared staff endpoint. UI callers receive a stable success/data/error contract. */
export async function POST(request: Request) {
  const staff = await requireRole(request, 'admin', 'waiter');
  if (isAuthorizationFailure(staff)) return staff;
  let client;
  let action: unknown;
  try {
    const input = await request.json().catch(() => null) as TableOperationInput | null;
    if (!input || typeof input !== 'object') throw new TableOperationError('INVALID_INPUT');
    action = input.action;
    const closing = input.action === 'close' || input.action === 'force_close'
      ? parseClosureAttempt(input, input.action)
      : null;
    const tableIds = closing ? [] : input.table_ids ? parseUuidList(input.table_ids) : [parseUuid(input.table_id)];
    client = await getPoolClient(); await client.query('BEGIN');
    let data: unknown;
    switch (input.action) {
      case 'assign': data = await runOncePerTableGroup(tableIds, (id) => assignGroup(client!, staff, id, input.waiter_id ?? staff.userId)); break;
      case 'unassign': data = await runOncePerTableGroup(tableIds, (id) => assignGroup(client!, staff, id, null)); break;
      case 'open': data = await openTables(client, staff, tableIds, 'staff'); break;
      case 'regenerate_code': data = await regenerateCode(client, staff, tableIds[0]); break;
      case 'close':
      case 'force_close':
        data = await closeGroups(client, staff, closing!);
        break;
      default: throw new TableOperationError('INVALID_INPUT');
    }
    await client.query('COMMIT');
    return NextResponse.json({ success: true, data });
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => undefined);
    if (!(error instanceof TableOperationError || error instanceof ServiceError)) console.error('Table operation failed', { action, restaurantId: staff.restaurantId, message: error instanceof Error ? error.message : String(error) });
    return tableOperationFailure(error);
  } finally { client?.release(); }
}
