import { NextResponse } from 'next/server';
import { createHash, timingSafeEqual } from 'node:crypto';
import { getPoolClient, query } from '@/lib/db';
import { createGuestAccess, setGuestCookie } from '@/lib/guest-session';
import { readJsonObject } from '@/lib/api-response';
import { sessionCredentialHash } from '@/lib/table-operations';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const maxOriginFailures = 5;
const maxSessionFailures = 20;
const sessionWideBucket = 'all-origins';
const attemptWindow = '10 minutes';

function fingerprint(request: Request) {
  const forwarded = request.headers.get('x-vercel-forwarded-for') ?? request.headers.get('x-forwarded-for');
  const ip = forwarded?.split(',')[0]?.trim() || 'unknown';
  return createHash('sha256').update(`${process.env.TABLE_ACCESS_RATE_LIMIT_SALT ?? 'table-access'}:${ip}`).digest('hex');
}

function matchesPin(code: string, hash: string | null) {
  return Boolean(hash && /^[a-f0-9]{64}$/.test(hash) &&
    timingSafeEqual(Buffer.from(sessionCredentialHash(code), 'hex'), Buffer.from(hash, 'hex')));
}

function privateFailure() { return NextResponse.json({ error: 'No se pudo validar el acceso a la mesa.' }, { status: 403 }); }

export async function POST(request: Request) {
  let client;
  try {
    const body = await readJsonObject(request);
    const { table_id: tableId, reservation_id: reservationId, code, name } = body ?? {};
    if (typeof tableId !== 'string' || !uuid.test(tableId) ||
      (reservationId !== undefined && (typeof reservationId !== 'string' || !uuid.test(reservationId))) ||
      typeof code !== 'string' || !/^\d{6}$/.test(code) || typeof name !== 'string' || !name.trim()) {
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
    if (!table || table.status !== 'occupied' || !table.current_session_id) return privateFailure();
    const sessionId = table.current_session_id;
    client = await getPoolClient();
    await client.query('BEGIN');
    // The session lock serializes PIN checks and failures across every table in the visit.
    const { rows: [activeSession] } = await client.query<{ reservation_guest_limit: number | null; session_credential_hash: string | null }>(`
      SELECT s.reservation_guest_limit, s.session_credential_hash
      FROM sessions s
      WHERE s.id = $1 AND s.restaurant_id = $2 AND s.status = 'active' AND s.session_credential_revoked_at IS NULL
        AND EXISTS (SELECT 1 FROM tables t JOIN restaurants r ON r.id = t.restaurant_id AND r.status = 'active'
          WHERE t.id = $3 AND t.restaurant_id = s.restaurant_id AND t.current_session_id = s.id AND t.status = 'occupied')
      FOR UPDATE OF s`, [sessionId, table.restaurant_id, table.id]);
    if (!activeSession) {
      await client.query('ROLLBACK');
      return privateFailure();
    }
    const origin = fingerprint(request);
    const buckets = [origin, sessionWideBucket];
    const { rows: failures } = await client.query<{ origin_hash: string; failures: number }>(`
      SELECT origin_hash, failures FROM guest_session_pin_attempts
      WHERE session_id = $1 AND origin_hash = ANY($2::text[]) AND window_started_at > now() - $3::interval`,
    [sessionId, buckets, attemptWindow]);
    if (failures.some((bucket) => bucket.failures >= (bucket.origin_hash === origin ? maxOriginFailures : maxSessionFailures))) {
      await client.query('ROLLBACK');
      return NextResponse.json({ error: 'Demasiados intentos. Inténtalo más tarde.' }, { status: 429, headers: { 'Retry-After': '600' } });
    }
    if (!matchesPin(code, activeSession.session_credential_hash)) {
      await client.query(`
        INSERT INTO guest_session_pin_attempts (session_id, origin_hash)
        SELECT $1, unnest($2::text[])
        ON CONFLICT (session_id, origin_hash) DO UPDATE SET
          failures = CASE WHEN guest_session_pin_attempts.window_started_at > now() - $3::interval
            THEN guest_session_pin_attempts.failures + 1 ELSE 1 END,
          window_started_at = CASE WHEN guest_session_pin_attempts.window_started_at > now() - $3::interval
            THEN guest_session_pin_attempts.window_started_at ELSE now() END`,
      [sessionId, buckets, attemptWindow]);
      await client.query('COMMIT');
      return privateFailure();
    }
    const guestLimit = activeSession.reservation_guest_limit;
    if (guestLimit !== null) {
      // Count after locking the session so concurrent joins see earlier admissions.
      const { rows: [guests] } = await client.query<{ count: number }>(
        'SELECT count(*)::int AS count FROM session_users WHERE restaurant_id = $1 AND session_id = $2',
        [table.restaurant_id, sessionId],
      );
      if (guests.count >= guestLimit) {
        await client.query('COMMIT');
        return NextResponse.json({ error: 'Aún no hay un lugar para unirse a la sesión. Consulta al personal.' }, { status: 409 });
      }
    }
    const accessToken = await createGuestAccess(client, { restaurantId: table.restaurant_id, sessionId, name });
    await client.query('COMMIT');
    const response = NextResponse.json({ success: true, table_id: table.id });
    setGuestCookie(response, accessToken);
    return response;
  } catch {
    if (client) await client.query('ROLLBACK').catch(() => undefined);
    return NextResponse.json({ error: 'No se pudo unir a la mesa' }, { status: 500 });
  } finally {
    client?.release();
  }
}
