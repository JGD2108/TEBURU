import { NextResponse } from 'next/server';
import { isAuthorizationFailure, requireRole } from '@/lib/auth';
import { getPoolClient } from '@/lib/db';
import { parseUuid } from '@/lib/table-operations';
import { TableOperationError } from '@/lib/table-operations-types';

export async function POST(request: Request) {
  const staff = await requireRole(request, 'admin', 'waiter');
  if (isAuthorizationFailure(staff)) return staff;

  let client: Awaited<ReturnType<typeof getPoolClient>> | undefined;
  try {
    const body = await request.json();
    const tableId = parseUuid(body?.table_id);
    client = await getPoolClient();
    await client.query('BEGIN');
    const table = await client.query<{ current_session_id: string | null; assigned_waiter_id: string | null }>(
      'SELECT current_session_id, assigned_waiter_id FROM tables WHERE id = $1 AND restaurant_id = $2 FOR UPDATE',
      [tableId, staff.restaurantId],
    );
    if (!table.rowCount) {
      await client.query('ROLLBACK');
      return NextResponse.json({ error: 'Mesa no encontrada' }, { status: 404 });
    }
    if (!table.rows[0].current_session_id) {
      await client.query('ROLLBACK');
      return NextResponse.json({ error: 'La mesa no tiene una sesión activa' }, { status: 409 });
    }
    if (staff.role === 'waiter' && table.rows[0].assigned_waiter_id !== staff.userId) {
      await client.query('ROLLBACK');
      return NextResponse.json({ error: 'No tienes permiso para atender esta mesa' }, { status: 403 });
    }

    await client.query(
      'UPDATE tables SET needs_attention = false WHERE restaurant_id = $1 AND current_session_id = $2',
      [staff.restaurantId, table.rows[0].current_session_id],
    );
    await client.query('COMMIT');
    return NextResponse.json({ success: true });
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => undefined);
    if (error instanceof TableOperationError && error.code === 'INVALID_INPUT') {
      return NextResponse.json({ error: 'Mesa inválida' }, { status: 400 });
    }
    console.error('Table attention acknowledgement error:', error);
    return NextResponse.json({ error: 'No se pudo apagar el llamado' }, { status: 500 });
  } finally {
    client?.release();
  }
}
