import { createHash, randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';
import type { PoolClient } from 'pg';
import { query } from '@/lib/db';

export const guestCookieName = 'teburu_guest_access';
const defaultGuestTokenLifetimeSeconds = 60 * 60 * 12;

export type GuestSession = {
  tokenId: string; restaurantId: string; sessionId: string; guestId: string; tableId: string; guestName: string; rawToken: string;
};

export function guestTokenLifetimeSeconds() {
  const configured = Number(process.env.GUEST_SESSION_TTL_SECONDS);
  return Number.isInteger(configured) && configured >= 300 && configured <= 60 * 60 * 24 * 7
    ? configured
    : defaultGuestTokenLifetimeSeconds;
}

export function newGuestToken() {
  return randomBytes(32).toString('base64url');
}

export function guestTokenHash(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

export async function createGuestAccess(client: PoolClient, input: { restaurantId: string; sessionId: string; name: string }) {
  const { rows: [guest] } = await client.query<{ id: string }>(
    'INSERT INTO session_users (restaurant_id, session_id, name) VALUES ($1, $2, $3) RETURNING id',
    [input.restaurantId, input.sessionId, input.name.trim().slice(0, 100)],
  );
  return issueGuestAccess(client, { sessionId: input.sessionId, guestId: guest.id });
}

export async function issueGuestAccess(
  client: PoolClient, input: { sessionId: string; guestId: string }, accessToken = newGuestToken(),
) {
  await client.query(
    `INSERT INTO guest_access_tokens (session_id, session_user_id, token_hash, expires_at)
     VALUES ($1, $2, $3, now() + ($4::integer * interval '1 second'))`,
    [input.sessionId, input.guestId, guestTokenHash(accessToken), guestTokenLifetimeSeconds()],
  );
  return accessToken;
}

export function setGuestCookie(response: NextResponse, token: string) {
  response.cookies.set(guestCookieName, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: guestTokenLifetimeSeconds(),
  });
}

export async function requireGuestSession(request: Request, expectedTableId?: string): Promise<GuestSession | NextResponse> {
  const token = request.headers.get('cookie')?.match(new RegExp(`(?:^|;\\s*)${guestCookieName}=([^;]+)`))?.[1];
  if (!token) return NextResponse.json({ error: 'Sesión de mesa requerida' }, { status: 401 });

  const lifetimeParameter = expectedTableId ? 3 : 2;
  const parameters = expectedTableId
    ? [guestTokenHash(token), expectedTableId, guestTokenLifetimeSeconds()]
    : [guestTokenHash(token), guestTokenLifetimeSeconds()];
  const expectedTableCheck = expectedTableId
    ? 'AND EXISTS (SELECT 1 FROM tables requested_table WHERE requested_table.id = $2 AND requested_table.restaurant_id = s.restaurant_id AND requested_table.current_session_id = gat.session_id)'
    : '';
  const tableIdField = expectedTableId ? '$2::uuid' : 's.table_id';
  const { rows } = await query<Omit<GuestSession, 'rawToken'>>(`
    UPDATE guest_access_tokens gat
    SET last_used_at = now(), expires_at = now() + ($${lifetimeParameter}::integer * interval '1 second')
    FROM sessions s, session_users su, restaurants r
    WHERE gat.token_hash = $1
      AND gat.revoked_at IS NULL AND gat.expires_at > now()
      AND s.id = gat.session_id AND su.id = gat.session_user_id AND su.session_id = s.id
      AND su.restaurant_id = s.restaurant_id AND s.status = 'active'
      AND r.id = s.restaurant_id AND r.status = 'active'
      ${expectedTableCheck}
    RETURNING gat.id AS "tokenId", s.restaurant_id AS "restaurantId", gat.session_id AS "sessionId", gat.session_user_id AS "guestId",
      ${tableIdField} AS "tableId", su.name AS "guestName"`, parameters);
  if (!rows[0]) return NextResponse.json({ error: 'La sesión de mesa expiró o fue cerrada' }, { status: 401 });
  return { ...rows[0], rawToken: token };
}

export function isGuestFailure(value: GuestSession | NextResponse): value is NextResponse {
  return value instanceof NextResponse;
}

/** Keeps polling tied to the visit rendered in the tab. */
export async function requireGuestVisit(request: Request, expectedTableId?: string) {
  const guest = await requireGuestSession(request, expectedTableId);
  if (isGuestFailure(guest)) return guest;
  const expected = new URL(request.url).searchParams.get('session_id');
  if (expected && guest.sessionId !== expected) {
    return NextResponse.json({ error: 'La visita cambió. Vuelve a ingresar a la mesa' }, { status: 409 });
  }
  return guest;
}
