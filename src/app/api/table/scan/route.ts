import { NextResponse } from 'next/server';
import { getPoolClient, query } from '@/lib/db';
import { createHash } from 'node:crypto';
import { enterReservationFromQr, hasActiveReservation, openTables, parseUuid, recordInvalidReservationAttempt, reservationAttemptsBlocked } from '@/lib/table-operations';
import { TableOperationError } from '@/lib/table-operations-types';
import { readJsonObject } from '@/lib/api-response';
import { createGuestAccess, setGuestCookie } from '@/lib/guest-session';

function fingerprint(request: Request) {
  const forwarded = request.headers.get('x-vercel-forwarded-for') ?? request.headers.get('x-forwarded-for');
  const ip = forwarded?.split(',')[0]?.trim() || 'unknown';
  return createHash('sha256').update(`${process.env.TABLE_ACCESS_RATE_LIMIT_SALT ?? 'table-access'}:${ip}`).digest('hex');
}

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
  try {
    const body = await readJsonObject(request);
    const { table_id, reservation_code, name } = body ?? {};
    const tableId = parseUuid(table_id).toLowerCase();
    const hasReservationCode = reservation_code !== undefined;
    const guestName = typeof name === 'string' ? name.trim() : '';
    if ((hasReservationCode && (typeof reservation_code !== 'string' || !reservation_code.trim())) ||
      ((!hasReservationCode || name !== undefined) && (!guestName || guestName.length > 100))) {
      throw new TableOperationError('INVALID_INPUT');
    }
    const located = await query<{ restaurant_id: string }>(`SELECT t.restaurant_id FROM tables t JOIN restaurants r ON r.id = t.restaurant_id AND r.status = 'active' WHERE t.id = $1`, [tableId]);
    if (!located.rowCount) return NextResponse.json({ error: 'Mesa no disponible', code: 'TABLE_NOT_FOUND' }, { status: 404 });
    const restaurantId = located.rows[0].restaurant_id;
    client = await getPoolClient();
    await client.query('BEGIN');
    if (typeof reservation_code === 'string') {
      const attempt = { restaurantId, tableId, origin: fingerprint(request) };
      if (await reservationAttemptsBlocked(client, attempt)) {
        await client.query('ROLLBACK');
        return NextResponse.json({ error: 'Demasiados intentos. Inténtalo más tarde.' }, {
          status: 429,
          headers: { 'Retry-After': '600' },
        });
      }
      await client.query('SAVEPOINT reservation_entry');
      try {
        const entry = await enterReservationFromQr(client, tableId, reservation_code.trim(), restaurantId, Boolean(guestName));
        if (!entry.sessionId) {
          await client.query('COMMIT');
          return NextResponse.json({ success: true, data: entry.arrival });
        }
        const token = await createGuestAccess(client, { restaurantId, sessionId: entry.sessionId, name: guestName });
        await client.query('COMMIT');
        return admittedGuest(tableId, token);
      } catch (error) {
        if (!(error instanceof TableOperationError) || error.code !== 'RESERVATION_NOT_FOUND') throw error;
        await client.query('ROLLBACK TO SAVEPOINT reservation_entry');
        await recordInvalidReservationAttempt(client, attempt);
        await client.query('COMMIT');
        return NextResponse.json({ error: 'No se pudo validar el acceso a la mesa.', code: error.code }, { status: 403 });
      }
    }
    const opened = await openTables(client, null, [tableId], 'qr', restaurantId);
    if (opened.reused) {
      await client.query('ROLLBACK');
      return NextResponse.json({ error: 'Ya hay una sesión abierta en esta mesa.', code: 'SESSION_ACTIVE' }, { status: 409 });
    }
    const accessToken = await createGuestAccess(client, { restaurantId, sessionId: opened.session_id, name: guestName });
    await client.query('COMMIT');
    return admittedGuest(tableId, accessToken);
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => undefined);
    const code = error instanceof TableOperationError ? error.code : 'INTERNAL_ERROR';
    const status = code === 'INVALID_INPUT' ? 400 : code === 'RESERVATION_ACTIVE' ? 409 : code === 'INTERNAL_ERROR' ? 500 : 403;
    return NextResponse.json({ error: 'No se pudo validar el acceso a la mesa.', code }, { status });
  } finally { client?.release(); }
}

function admittedGuest(tableId: string, token: string) {
  const response = NextResponse.json({ success: true, table_id: tableId });
  setGuestCookie(response, token);
  return response;
}
