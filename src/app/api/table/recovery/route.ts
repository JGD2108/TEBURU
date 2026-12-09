import { createHash } from 'node:crypto';
import { NextResponse } from 'next/server';
import { readJsonObject } from '@/lib/api-response';
import { getPoolClient, query } from '@/lib/db';
import { isServiceId, lockDeliverySessions } from '@/lib/deliveries';
import { guestAccessAttempts } from '@/lib/guest-access-attempts';
import { rotateGuestRecoveryCode } from '@/lib/guest-recovery';
import { guestTokenHash, isGuestFailure, issueGuestAccess, requireGuestVisit, setGuestCookie } from '@/lib/guest-session';

const recoveryAttemptId = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const noStore = { 'Cache-Control': 'no-store' };

function privateFailure(status = 403) {
  return NextResponse.json({ error: 'No se pudo recuperar el acceso a la mesa.' }, { status, headers: noStore });
}

function recoveredAccess(tableId: string, token: string) {
  const response = NextResponse.json({ table_id: tableId.toLowerCase() }, { headers: noStore });
  setGuestCookie(response, token);
  return response;
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const tableId = params.get('table_id');
  if (!isServiceId(tableId)) return privateFailure(400);

  const guest = await requireGuestVisit(request, tableId);
  if (isGuestFailure(guest)) return guest;

  const { rows: [credential] } = await query<{ recovery_id: string; code: string }>(`
    SELECT credential.recovery_id, credential.code
    FROM guest_recovery_credentials credential
    JOIN guest_access_tokens access ON access.session_user_id = credential.session_user_id
    JOIN sessions session ON session.id = access.session_id AND session.status = 'active'
    JOIN restaurants restaurant ON restaurant.id = session.restaurant_id AND restaurant.status = 'active'
    JOIN tables t ON t.restaurant_id = restaurant.id AND t.current_session_id = session.id AND t.id = $3
    WHERE access.id = $1 AND access.session_user_id = $2
      AND access.revoked_at IS NULL AND access.expires_at > statement_timestamp()`,
  [guest.tokenId, guest.guestId, tableId]);
  if (!credential) return privateFailure(401);
  return NextResponse.json(credential, { headers: noStore });
}

export async function POST(request: Request) {
  const { table_id: tableId, recovery_id: recoveryId, code, attempt_id: attemptId } = await readJsonObject(request) ?? {};
  if (!isServiceId(tableId) || typeof recoveryId !== 'string' || !/^[a-f0-9]{12}$/i.test(recoveryId) ||
    typeof code !== 'string' || !/^\d{4}$/.test(code) ||
    typeof attemptId !== 'string' || !recoveryAttemptId.test(attemptId)) return privateFailure(400);

  let client;
  try {
    const { rows: [table] } = await query<{ restaurant_id: string; current_session_id: string }>(`
      SELECT t.restaurant_id, t.current_session_id
      FROM tables t JOIN restaurants r ON r.id = t.restaurant_id AND r.status = 'active'
      WHERE t.id = $1 AND t.current_session_id IS NOT NULL AND t.status = 'occupied'`, [tableId]);
    if (!table) return privateFailure();

    client = await getPoolClient();
    await client.query('BEGIN');
    const sessionId = table.current_session_id;
    const restaurantId = table.restaurant_id;
    const sessions = await lockDeliverySessions(client, restaurantId, [sessionId]);
    const session = sessions.get(sessionId);
    const restaurant = await client.query("SELECT 1 FROM restaurants WHERE id = $1 AND status = 'active' FOR SHARE", [restaurantId]);
    if (session?.status !== 'active' || !session.tables.some(({ id }) => id === tableId.toLowerCase()) || !restaurant.rowCount) {
      await client.query('ROLLBACK');
      return privateFailure();
    }

    // The client keeps this random nonce for retries of the same submission.
    // Store only the bearer hash so a lost response can be replayed without rotating again.
    const identifier = recoveryId.toUpperCase();
    const bearer = createHash('sha256')
      .update(`teburu:guest-recovery:${sessionId}:${identifier}:${code}:${attemptId.toLowerCase()}`)
      .digest('base64url');
    const { rows: [prior] } = await client.query<{ active: boolean }>(`
      SELECT access.revoked_at IS NULL AND access.expires_at > statement_timestamp() AS active
      FROM guest_access_tokens access
      JOIN session_users guest ON guest.id = access.session_user_id AND guest.session_id = access.session_id
      JOIN guest_recovery_credentials credential ON credential.session_user_id = guest.id
      WHERE access.token_hash = $1 AND access.session_id = $2
        AND guest.restaurant_id = $3 AND credential.recovery_id = $4
      FOR SHARE OF credential`, [guestTokenHash(bearer), sessionId, restaurantId, identifier]);
    if (prior) {
      await client.query('ROLLBACK');
      return prior.active ? recoveredAccess(tableId, bearer) : privateFailure();
    }

    const attempts = await guestAccessAttempts(client, sessionId, request, 'recovery');
    if (attempts.limited) {
      await client.query('ROLLBACK');
      return NextResponse.json({ error: 'Demasiados intentos. Inténtalo más tarde.' }, {
        status: 429, headers: { ...noStore, 'Retry-After': attempts.retryAfter },
      });
    }
    const { rows: [guest] } = await client.query<{ id: string }>(`
      SELECT guest.id
      FROM guest_recovery_credentials credential
      JOIN session_users guest ON guest.id = credential.session_user_id
      WHERE guest.session_id = $1 AND guest.restaurant_id = $2
        AND credential.recovery_id = $3 AND credential.code = $4
      FOR UPDATE OF credential`, [sessionId, restaurantId, identifier, code]);
    if (!guest) {
      await attempts.recordFailure();
      await client.query('COMMIT');
      return privateFailure();
    }

    const replacement = await rotateGuestRecoveryCode(client, { sessionId, guestId: guest.id });
    if (replacement === null) {
      await client.query('ROLLBACK');
      return privateFailure();
    }
    await issueGuestAccess(client, { sessionId, guestId: guest.id }, bearer);
    await client.query('COMMIT');
    return recoveredAccess(tableId, bearer);
  } catch {
    if (client) await client.query('ROLLBACK').catch(() => undefined);
    return NextResponse.json({ error: 'No se pudo recuperar el acceso. Inténtalo de nuevo.' }, { status: 500, headers: noStore });
  } finally {
    client?.release();
  }
}
