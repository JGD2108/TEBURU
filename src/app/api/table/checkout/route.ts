import { NextResponse } from 'next/server';
import { getPoolClient } from '@/lib/db';
import { isAuthorizationFailure, requireRole } from '@/lib/auth';
import { closeGroup, parseUuid } from '@/lib/table-operations';
import { TableOperationError } from '@/lib/table-operations-types';

export async function POST(request: Request) {
  const staff = await requireRole(request, 'admin', 'waiter');
  if (isAuthorizationFailure(staff)) return staff;
  let client;
  try {
    const { table_id: rawTableId } = await request.json();
    const tableId = parseUuid(rawTableId);
    client = await getPoolClient();
    await client.query('BEGIN');
    const result = await closeGroup(client, staff, tableId, false);
    await client.query('COMMIT');
    return NextResponse.json({ success: true, data: result });
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => undefined);
    console.error('Checkout API error:', error);
    if (error instanceof TableOperationError) {
      const status = error.code === 'FORBIDDEN' ? 403 : error.code === 'SESSION_NOT_FOUND' ? 404 : error.code === 'INVALID_INPUT' ? 400 : 409;
      return NextResponse.json({ error: error.code === 'PENDING_ITEMS' ? 'Hay platos pendientes de entrega' : 'No se pudo cerrar la mesa', code: error.code, pending_items: error.pendingItems }, { status });
    }
    return NextResponse.json({ error: 'No se pudo cerrar la mesa' }, { status: 500 });
  } finally {
    client?.release();
  }
}
