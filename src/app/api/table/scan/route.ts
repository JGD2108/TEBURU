import { NextResponse } from 'next/server';
import { getPoolClient, query } from '@/lib/db';
import { createHash } from 'node:crypto';
import { hasActiveReservation, recordReservationArrivalByCode, openTables, parseUuid, recordInvalidTableAccessAttempt } from '@/lib/table-operations';
import { TableOperationError } from '@/lib/table-operations-types';
import { readJsonObject } from '@/lib/api-response';
import { createGuestAccess, setGuestCookie } from '@/lib/guest-session';

/** Public QR entry: it never discloses the staff-only access code. */
const maxInvalidAttempts = 5;
function fingerprint(request: Request) { return createHash('sha256').update(`${process.env.TABLE_ACCESS_RATE_LIMIT_SALT ?? 'table-access'}:${request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown'}:${request.headers.get('user-agent') ?? ''}`).digest('hex'); }

export async function GET(request: Request) {
  let client;
  try {
    const tableId = parseUuid(new URL(request.url).searchParams.get('table_id'));
    client = await getPoolClient();
    const { rows: [table] } = await client.query<{ restaurant_id: string; status: string; session_status: string | null }>(`
      SELECT t.restaurant_id, t.status, s.status AS session_status
      FROM tables t
      JOIN restaurants r ON r.id = t.restaurant_id AND r.status = 'active'
      LEFT JOIN sessions s ON s.id = t.current_session_id AND s.restaurant_id = t.restaurant_id
      WHERE t.id = $1`, [tableId]);
    if (!table) return NextResponse.json({ error: 'Mesa no disponible', code: 'TABLE_NOT_FOUND' }, { status: 404 });
    let state = 'unavailable';
    if (table.session_status === 'active') state = 'active';
    else if (table.status === 'available' && table.session_status === null) {
      state = await hasActiveReservation(client, table.restaurant_id, [tableId]) ? 'reserved' : 'available';
    }
    return NextResponse.json({ success: true, data: { state } }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    if (error instanceof TableOperationError) return NextResponse.json({ error: 'Mesa no válida.' }, { status: 400 });
    return NextResponse.json({ error: 'No se pudo consultar la mesa.' }, { status: 500 });
  } finally {
    client?.release();
  }
}

export async function POST(request: Request) {
  let client;
  let tableId: string | null = null;
  let restaurantId: string | null = null;
  let suppliedReservationCode = false;
  try {
    const body = await readJsonObject(request);
    const { table_id, reservation_code, name } = body ?? {};
    tableId = parseUuid(table_id);
    suppliedReservationCode = reservation_code !== undefined;
    if (suppliedReservationCode && (typeof reservation_code !== 'string' || !reservation_code.trim())) {
      throw new TableOperationError('INVALID_INPUT');
    }
    const located = await query<{ restaurant_id: string }>(`SELECT t.restaurant_id FROM tables t JOIN restaurants r ON r.id = t.restaurant_id AND r.status = 'active' WHERE t.id = $1`, [tableId]);
    if (!located.rowCount) return NextResponse.json({ error: 'Mesa no disponible', code: 'TABLE_NOT_FOUND' }, { status: 404 });
    restaurantId = located.rows[0].restaurant_id;
    client = await getPoolClient(); await client.query('BEGIN');
    if (typeof reservation_code === 'string') {
      const arrival = await recordReservationArrivalByCode(client, tableId, reservation_code.trim(), restaurantId);
      await client.query('COMMIT');
      return NextResponse.json({ success: true, data: arrival });
    }
    if (typeof name !== 'string' || !name.trim()) throw new TableOperationError('INVALID_INPUT');
    const opened = await openTables(client, null, [tableId], 'qr', restaurantId);
    if (opened.reused) {
      await client.query('ROLLBACK');
      return NextResponse.json({ error: 'Ya hay una sesión abierta en esta mesa.', code: 'SESSION_ACTIVE' }, { status: 409 });
    }
    const accessToken = await createGuestAccess(client, { restaurantId, sessionId: opened.session_id, name });
    await client.query('COMMIT');
    const response = NextResponse.json({ success: true, table_id: tableId });
    setGuestCookie(response, accessToken);
    return response;
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => undefined);
    const code = error instanceof TableOperationError ? error.code : 'INTERNAL_ERROR';
    if (client && suppliedReservationCode && tableId && restaurantId && ['RESERVATION_NOT_FOUND', 'TABLE_UNAVAILABLE', 'RESERVATION_ACTIVE'].includes(code)) {
      await client.query('BEGIN');
      const attempts = await recordInvalidTableAccessAttempt(client, { restaurantId, tableId, kind: 'reservation_open', fingerprint: fingerprint(request) });
      await client.query('COMMIT');
      if (attempts > maxInvalidAttempts) return NextResponse.json({ error: 'Demasiados intentos. Inténtalo más tarde.' }, { status: 429 });
    }
    const status = code === 'INVALID_INPUT' ? 400 : code === 'RESERVATION_ACTIVE' ? 409 : code === 'INTERNAL_ERROR' ? 500 : 403;
    return NextResponse.json({ error: 'No se pudo validar el acceso a la mesa.', code }, { status });
  } finally { client?.release(); }
}
