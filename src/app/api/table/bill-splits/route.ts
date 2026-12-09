import { NextResponse } from 'next/server';
import { getPoolClient } from '@/lib/db';
import { isGuestFailure, requireGuestSession, requireGuestVisit } from '@/lib/guest-session';
import { ServiceError } from '@/lib/deliveries';
import { runGuestServiceOperation } from '@/lib/guest-service-operation';
import { splitTotal, type BillSplitMode } from '@/lib/bill-split';

export async function GET(request: Request) {
  const guest = await requireGuestVisit(request);
  if (isGuestFailure(guest)) return guest;
  const client = await getPoolClient();
  try {
    const { rows } = await client.query(
      `SELECT bs.id, bs.status, bs.mode, bs.total, bs.created_at,
         json_agg(json_build_object('name', su.name, 'amount', bsp.amount) ORDER BY su.joined_at) AS participants
       FROM bill_splits bs
       JOIN bill_split_participants bsp ON bsp.bill_split_id = bs.id
       JOIN session_users su ON su.id = bsp.session_user_id
       WHERE bs.session_id = $1 AND bs.archived_at IS NULL GROUP BY bs.id ORDER BY bs.created_at DESC LIMIT 1`, [guest.sessionId]
    );
    return NextResponse.json({ data: rows[0] ?? null });
  } finally { client.release(); }
}

export async function POST(request: Request) {
  const guest = await requireGuestSession(request);
  if (isGuestFailure(guest)) return guest;
  try {
    const body = await request.json().catch(() => null);
    if (!['own_items', 'equal', 'custom'].includes(body?.mode)) return NextResponse.json({ error: 'Modo de división inválido' }, { status: 400 });
    const mode = body.mode as BillSplitMode;
    const requestedParticipants = mode === 'custom' ? body.participants : undefined;
    const input = { mode, ...(mode === 'custom' && { participants: requestedParticipants }) };
    return await runGuestServiceOperation(guest, body, 'guest_request_split', input, async (client) => {
      const guests = await client.query<{ id: string; ownTotal: number }>(
        `SELECT su.id, COALESCE(SUM(oi.current_quantity * oi.unit_price), 0)::float8 AS "ownTotal"
         FROM session_users su LEFT JOIN orders o ON o.user_id = su.id AND o.session_id = su.session_id
           AND o.restaurant_id = su.restaurant_id AND o.status <> 'cancelled'
         LEFT JOIN order_items oi ON oi.order_id = o.id AND oi.restaurant_id = o.restaurant_id
         WHERE su.session_id = $1 AND su.restaurant_id = $2 GROUP BY su.id ORDER BY su.joined_at, su.id`, [guest.sessionId, guest.restaurantId]
      );
      const total = guests.rows.reduce((sum, row) => sum + Number(row.ownTotal), 0);
      const existing = await client.query("SELECT id FROM bill_splits WHERE session_id = $1 AND archived_at IS NULL AND status IN ('requested', 'acknowledged')", [guest.sessionId]);
      if (existing.rowCount) {
        throw new ServiceError(409, 'Ya existe una solicitud de cobro activa para esta mesa.');
      }
      const participants = splitTotal(mode, guests.rows, total, guest.guestId, requestedParticipants);
      const split = await client.query<{ id: string }>(
        `INSERT INTO bill_splits (restaurant_id, session_id, requested_by, mode, total) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [guest.restaurantId, guest.sessionId, guest.guestId, mode, total]
      );
      for (const participant of participants) await client.query(
        'INSERT INTO bill_split_participants (bill_split_id, session_user_id, amount) VALUES ($1, $2, $3)', [split.rows[0].id, participant.guestId, participant.amount]
      );
      return { body: { data: { id: split.rows[0].id, total, participants } }, status: 201 };
    });
  } catch (error) {
    if (error instanceof ServiceError) return NextResponse.json({ error: error.message }, { status: error.status });
    if (error instanceof Error && error.message === 'INVALID_SPLIT') {
      return NextResponse.json({ error: 'La división no coincide con el total de la mesa' }, { status: 400 });
    }
    console.error('Bill split request error:', error);
    return NextResponse.json({ error: 'No se pudo solicitar la cuenta' }, { status: 500 });
  }
}
