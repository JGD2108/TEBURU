import { NextResponse } from 'next/server';
import { createHash } from 'node:crypto';
import { getPoolClient, query } from '@/lib/db';
import { recordInvalidTableAccessAttempt } from '@/lib/table-operations';
import { guestTokenLifetimeSeconds, newGuestToken, setGuestCookie } from '@/lib/guest-session';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const maxInvalidAttempts = 5;
function fingerprint(request: Request) { return createHash('sha256').update(`${process.env.TABLE_ACCESS_RATE_LIMIT_SALT ?? 'table-access'}:${request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown'}:${request.headers.get('user-agent') ?? ''}`).digest('hex'); }
function privateFailure() { return NextResponse.json({ error: 'No se pudo validar el acceso a la mesa.' }, { status: 403 }); }

export async function POST(request: Request) {
  let client;
  try {
    const { table_id: tableId, reservation_id: reservationId, code, name } = await request.json();
    if (!uuid.test(tableId) || (reservationId !== undefined && !uuid.test(reservationId)) || typeof code !== 'string' || !/^\d{6}$/.test(code) || typeof name !== 'string' || !name.trim()) {
      return NextResponse.json({ error: 'Datos de acceso inválidos' }, { status: 400 });
    }
    type JoinTable = { id: string; restaurant_id: string; current_session_id: string | null; status: string };
    const tableResult = reservationId
      ? await query<JoinTable>(`
        SELECT t.id, t.restaurant_id, t.current_session_id, t.status
        FROM tables scanned
        JOIN restaurants venue ON venue.id = scanned.restaurant_id AND venue.status = 'active'
        JOIN table_operation_events event ON event.restaurant_id = scanned.restaurant_id
          AND event.reservation_id = $2 AND event.result = 'success'
          AND event.operation IN ('open', 'reservation_arrived')
        JOIN sessions visit ON visit.id = event.session_id AND visit.restaurant_id = scanned.restaurant_id
          AND visit.status = 'active'
        JOIN tables t ON t.id = visit.table_id AND t.restaurant_id = scanned.restaurant_id
          AND t.current_session_id = visit.id
        WHERE scanned.id = $1 LIMIT 1`, [tableId, reservationId])
      : await query<JoinTable>(`
        SELECT t.id, t.restaurant_id, t.current_session_id, t.status
        FROM tables t JOIN restaurants r ON r.id = t.restaurant_id WHERE t.id = $1 AND r.status = 'active'`, [tableId]);
    const table = tableResult.rows[0];
    client = await getPoolClient();
    await client.query('BEGIN');
    if (!table || table.status !== 'occupied' || !table.current_session_id) {
      await recordInvalidTableAccessAttempt(client, { restaurantId: table?.restaurant_id ?? null, tableId: table?.id ?? null, kind: 'session_join', fingerprint: fingerprint(request) });
      await client.query('COMMIT');
      return privateFailure();
    }
    const activeSession = await client.query<{ reservation_guest_limit: number | null }>(
      `SELECT reservation_guest_limit FROM sessions WHERE id = $1 AND restaurant_id = $2 AND status = 'active' AND session_credential_revoked_at IS NULL AND session_credential_hash = $3 FOR UPDATE`, [table.current_session_id, table.restaurant_id, createHash('sha256').update(code).digest('hex')]
    );
    if (!activeSession.rowCount) {
      const attempts = await recordInvalidTableAccessAttempt(client, { restaurantId: table.restaurant_id, tableId: table.id, kind: 'session_join', fingerprint: fingerprint(request) });
      await client.query('COMMIT');
      return attempts > maxInvalidAttempts ? NextResponse.json({ error: 'Demasiados intentos. Inténtalo más tarde.' }, { status: 429 }) : privateFailure();
    }
    const guestLimit = activeSession.rows[0].reservation_guest_limit;
    if (guestLimit !== null) {
      // Count after locking the session so concurrent joins see earlier admissions.
      const { rows: [guests] } = await client.query<{ count: number }>(
        'SELECT count(*)::int AS count FROM session_users WHERE restaurant_id = $1 AND session_id = $2',
        [table.restaurant_id, table.current_session_id],
      );
      if (guests.count >= guestLimit) {
        await client.query('COMMIT');
        return NextResponse.json({ error: 'Aún no hay un lugar para unirse a la sesión. Consulta al personal.' }, { status: 409 });
      }
    }
    const guest = await client.query(
      `INSERT INTO session_users (restaurant_id, session_id, name) VALUES ($1, $2, $3) RETURNING id`,
      [table.restaurant_id, table.current_session_id, name.trim().slice(0, 100)]
    );
    const accessToken = newGuestToken();
    await client.query(
      `INSERT INTO guest_access_tokens (session_id, session_user_id, token_hash, expires_at)
       VALUES ($1, $2, encode(digest($3, 'sha256'), 'hex'), now() + ($4::integer * interval '1 second'))`,
      [table.current_session_id, guest.rows[0].id, accessToken, guestTokenLifetimeSeconds()]
    );
    await client.query('COMMIT');
    const response = NextResponse.json({ success: true, table_id: table.id });
    setGuestCookie(response, accessToken);
    return response;
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => undefined);
    console.error('Table join error:', error);
    return NextResponse.json({ error: 'No se pudo unir a la mesa' }, { status: 500 });
  } finally {
    client?.release();
  }
}
