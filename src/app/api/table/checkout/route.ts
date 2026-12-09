import { NextResponse } from 'next/server';
import { getPoolClient } from '@/lib/db';
import { isAuthorizationFailure, requireRole } from '@/lib/auth';
import { ServiceError } from '@/lib/deliveries';
import { closeGroups, parseClosureAttempt } from '@/lib/session-closure';
import { tableOperationFailure } from '@/lib/table-operation-response';
import { TableOperationError } from '@/lib/table-operations-types';

export async function POST(request: Request) {
  const staff = await requireRole(request, 'admin', 'waiter');
  if (isAuthorizationFailure(staff)) return staff;
  let client;
  try {
    const input = await request.json().catch(() => null);
    if (!input || typeof input !== 'object' || typeof input.table_id !== 'string') {
      throw new TableOperationError('INVALID_INPUT');
    }
    const attempt = parseClosureAttempt({
      table_id: input.table_id, session_id: input.session_id, operation_id: input.operation_id,
      assignment_revision: input.assignment_revision,
    }, 'close');
    client = await getPoolClient();
    await client.query('BEGIN');
    const [result] = await closeGroups(client, staff, attempt);
    await client.query('COMMIT');
    return NextResponse.json({ success: true, data: result });
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => undefined);
    if (!(error instanceof TableOperationError || error instanceof ServiceError)) {
      console.error('Checkout API error:', error);
    }
    return tableOperationFailure(error);
  } finally {
    client?.release();
  }
}
