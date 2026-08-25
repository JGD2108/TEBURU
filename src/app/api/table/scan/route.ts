import { NextResponse } from 'next/server';
import { getPoolClient, query } from '@/lib/db';
import { openTables, parseUuid } from '@/lib/table-operations';
import { TableOperationError } from '@/lib/table-operations-types';

/** Public QR entry: it never discloses the staff-only access code. */
export async function POST(request: Request) {
  let client;
  try {
    const { table_id } = await request.json(); const tableId = parseUuid(table_id);
    const located = await query<{ restaurant_id: string }>(`SELECT t.restaurant_id FROM tables t JOIN restaurants r ON r.id = t.restaurant_id AND r.status = 'active' WHERE t.id = $1`, [tableId]);
    if (!located.rowCount) return NextResponse.json({ error: 'Mesa no disponible', code: 'TABLE_NOT_FOUND' }, { status: 404 });
    client = await getPoolClient(); await client.query('BEGIN');
    const opened = await openTables(client, null, [tableId], 'qr', located.rows[0].restaurant_id);
    await client.query('COMMIT');
    return NextResponse.json({ success: true, data: { session_id: opened.session_id, requires_code: true, reused: opened.reused } });
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => undefined);
    const code = error instanceof TableOperationError ? error.code : 'INTERNAL_ERROR';
    const status = code === 'RESERVATION_ACTIVE' || code === 'TABLE_UNAVAILABLE' ? 409 : code === 'INVALID_INPUT' ? 400 : 500;
    return NextResponse.json({ error: code === 'RESERVATION_ACTIVE' ? 'Mesa reservada en este horario.' : 'No se pudo abrir la mesa.', code }, { status });
  } finally { client?.release(); }
}
