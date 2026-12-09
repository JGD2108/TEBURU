import { NextResponse } from 'next/server';
import { getPoolClient, query } from '@/lib/db';
import { createHash } from 'node:crypto';
import { openReservationTables, openTables, parseUuid, recordInvalidTableAccessAttempt } from '@/lib/table-operations';
import { TableOperationError } from '@/lib/table-operations-types';

/** Public QR entry: it never discloses the staff-only access code. */
const maxInvalidAttempts = 5;
function fingerprint(request: Request) { return createHash('sha256').update(`${process.env.TABLE_ACCESS_RATE_LIMIT_SALT ?? 'table-access'}:${request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown'}:${request.headers.get('user-agent') ?? ''}`).digest('hex'); }
export async function POST(request: Request) {
  let client;
  let tableId: string | null = null;
  let restaurantId: string | null = null;
  let suppliedReservationCode = false;
  try {
    const { table_id, reservation_code, name } = await request.json(); tableId = parseUuid(table_id);
    suppliedReservationCode = typeof reservation_code === 'string' && Boolean(reservation_code.trim());
    if (suppliedReservationCode && (typeof name !== 'string' || !name.trim())) return NextResponse.json({ error: 'Ingresa tu nombre para unirte a la mesa.' }, { status: 400 });
    const located = await query<{ restaurant_id: string }>(`SELECT t.restaurant_id FROM tables t JOIN restaurants r ON r.id = t.restaurant_id AND r.status = 'active' WHERE t.id = $1`, [tableId]);
    if (!located.rowCount) return NextResponse.json({ error: 'Mesa no disponible', code: 'TABLE_NOT_FOUND' }, { status: 404 });
    restaurantId = located.rows[0].restaurant_id;
    client = await getPoolClient(); await client.query('BEGIN');
    if (suppliedReservationCode) {
      const arrival = await openReservationTables(client, tableId, reservation_code.trim(), restaurantId);
      await client.query('COMMIT');
      return NextResponse.json({ success: true, data: arrival });
    }
    const opened = await openTables(client, null, [tableId], 'qr', restaurantId);
    await client.query('COMMIT');
    return NextResponse.json({ success: true, data: { session_id: opened.session_id, requires_code: true, reused: opened.reused } });
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => undefined);
    const code = error instanceof TableOperationError ? error.code : 'INTERNAL_ERROR';
    if (client && suppliedReservationCode && tableId && restaurantId && ['RESERVATION_NOT_FOUND', 'TABLE_UNAVAILABLE', 'RESERVATION_ACTIVE'].includes(code)) {
      await client.query('BEGIN');
      const attempts = await recordInvalidTableAccessAttempt(client, { restaurantId, tableId, kind: 'reservation_open', fingerprint: fingerprint(request) });
      await client.query('COMMIT');
      if (attempts > maxInvalidAttempts) return NextResponse.json({ error: 'Demasiados intentos. Inténtalo más tarde.' }, { status: 429 });
    }
    const status = code === 'INVALID_INPUT' ? 400 : code === 'RESERVATION_ACTIVE' ? 409 : 403;
    return NextResponse.json({ error: 'No se pudo validar el acceso a la mesa.', code }, { status });
  } finally { client?.release(); }
}
