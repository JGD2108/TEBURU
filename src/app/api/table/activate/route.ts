import { NextResponse } from 'next/server';
import { getPoolClient } from '@/lib/db';
import { isAuthorizationFailure, requireRole } from '@/lib/auth';
import { openTables, parseUuidList } from '@/lib/table-operations';
import { TableOperationError } from '@/lib/table-operations-types';

const messages: Record<string, string> = { INVALID_INPUT: 'Selecciona entre una y veinte mesas válidas.', FORBIDDEN: 'Solo puedes activar mesas asignadas a ti.', TABLE_UNAVAILABLE: 'Todas las mesas deben estar disponibles antes de activarlas.', GROUP_CONFLICT: 'Para combinar mesas, todas deben pertenecer al mismo grupo.', RESERVATION_ACTIVE: 'La mesa está reservada en este horario.' };

export async function POST(request: Request) {
  const staff = await requireRole(request, 'admin', 'waiter');
  if (isAuthorizationFailure(staff)) return staff;

  let client;
  try {
    const { table_ids: tableIds } = await request.json();
    const ids = parseUuidList(tableIds);
    client = await getPoolClient();
    await client.query('BEGIN');
    const result = await openTables(client, staff, ids, 'staff');
    await client.query('COMMIT');
    return NextResponse.json({
      success: true,
      pin: result.code,
      session_id: result.session_id,
      tables: result.tables.map((table) => ({ id: table.id, table_number: table.table_number })),
    });
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => undefined);
    if (error instanceof TableOperationError) {
      const status = error.code === 'FORBIDDEN' ? 403 : error.code === 'TABLE_NOT_FOUND' ? 404 : error.code === 'INVALID_INPUT' ? 400 : 409;
      return NextResponse.json({ error: messages[error.code] ?? 'No se pudo activar la mesa', code: error.code }, { status });
    }
    console.error('Table activation error:', error);
    return NextResponse.json({ error: 'No se pudo activar la mesa' }, { status: 500 });
  } finally {
    client?.release();
  }
}
