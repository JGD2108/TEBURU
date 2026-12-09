import { NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { isGuestFailure, requireGuestVisit } from '@/lib/guest-session';
import { parseUuid } from '@/lib/table-operations';

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  let tableId: string;
  try {
    tableId = parseUuid(params.get('table_id'));
    parseUuid(params.get('session_id'), 'session_id');
  } catch {
    return NextResponse.json({ error: 'Mesa o sesión no válida.' }, { status: 400 });
  }

  const guest = await requireGuestVisit(request, tableId);
  if (isGuestFailure(guest)) return guest;

  const { rows: [session] } = await query<{ pin: string }>(`
    SELECT s.code AS pin
    FROM sessions s
    JOIN tables t ON t.id = $4 AND t.restaurant_id = s.restaurant_id AND t.current_session_id = s.id
    JOIN guest_access_tokens access ON access.id = $3 AND access.session_id = s.id
    WHERE s.id = $1 AND s.restaurant_id = $2 AND s.status = 'active'
      AND s.session_credential_hash IS NOT NULL AND s.session_credential_revoked_at IS NULL
      AND access.revoked_at IS NULL AND access.expires_at > now()`,
  [guest.sessionId, guest.restaurantId, guest.tokenId, tableId]);
  if (!session) return NextResponse.json({ error: 'El PIN de sesión no está disponible.' }, { status: 403 });
  return NextResponse.json({ pin: session.pin }, { headers: { 'Cache-Control': 'no-store' } });
}
