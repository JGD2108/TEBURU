import { NextResponse } from 'next/server';
import { isAuthorizationFailure, requireRole } from '@/lib/auth';
import { getPoolClient } from '@/lib/db';
import { assignTableToWaiter, normalizeTableId, TableAssignmentError } from '@/lib/table-assignment';
import { assignGroup } from '@/lib/table-operations';

const messages = {
  INVALID_TABLE: 'Mesa inválida.',
  TABLE_NOT_FOUND: 'Mesa no encontrada.',
  TABLE_ASSIGNED_TO_ANOTHER_WAITER: 'La mesa ya está asignada a otro mesero.',
};

/** Self-assignment is deliberately separate from the administrator assignment API. */
export async function POST(request: Request) {
  const staff = await requireRole(request, 'waiter');
  if (isAuthorizationFailure(staff)) return staff;

  let client;
  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      throw new TableAssignmentError('INVALID_TABLE');
    }
    const tableId = normalizeTableId(
      typeof body === 'object' && body !== null ? (body as Record<string, unknown>).table_id : undefined
    );
    client = await getPoolClient();
    await client.query('BEGIN');
    const result = await assignTableToWaiter(client, staff, tableId);
    await client.query('COMMIT');
    return NextResponse.json({ success: true, data: result });
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => undefined);
    if (error instanceof TableAssignmentError) {
      const status = error.code === 'TABLE_ASSIGNED_TO_ANOTHER_WAITER' ? 409 : error.code === 'TABLE_NOT_FOUND' ? 404 : 400;
      return NextResponse.json({ error: messages[error.code] }, { status });
    }
    console.error('Table self-assignment error:', error);
    return NextResponse.json({ error: 'No se pudo asignar la mesa' }, { status: 500 });
  } finally {
    client?.release();
  }
}

export async function DELETE(request: Request) {
  const staff = await requireRole(request, 'waiter');
  if (isAuthorizationFailure(staff)) return staff;
  let client;
  try {
    const body = await request.json();
    const tableId = normalizeTableId(body?.table_id);
    client = await getPoolClient(); await client.query('BEGIN');
    const result = await assignGroup(client, staff, tableId, null);
    await client.query('COMMIT');
    return NextResponse.json({ success: true, data: result });
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => undefined);
    if (error instanceof TableAssignmentError) return NextResponse.json({ error: messages[error.code] }, { status: error.code === 'TABLE_NOT_FOUND' ? 404 : 403 });
    return NextResponse.json({ error: 'No se pudo liberar la mesa' }, { status: 500 });
  } finally { client?.release(); }
}
