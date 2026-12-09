import { NextResponse } from 'next/server';
import { clearGuestCookie, isGuestFailure, requireGuestVisit, setGuestCookie } from '@/lib/guest-session';

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const tableId = params.get('table_id');
  if (!tableId) return NextResponse.json({ error: 'Falta el ID de la mesa' }, { status: 400 });
  const guest = await requireGuestVisit(request, tableId);
  if (isGuestFailure(guest)) {
    if (!params.has('session_id')) clearGuestCookie(guest);
    return guest;
  }
  const response = NextResponse.json({ table_id: guest.tableId, session_id: guest.sessionId, name: guest.guestName });
  setGuestCookie(response, guest.rawToken);
  return response;
}
