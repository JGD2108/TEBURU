import { NextResponse } from 'next/server';
import { getPoolClient } from '@/lib/db';
import { isGuestFailure, requireGuestSession } from '@/lib/guest-session';
import { lockGuestServiceSession, ServiceError } from '@/lib/deliveries';
import { splitTotal, type BillSplitMode } from '@/lib/bill-split';

export async function GET(request: Request) {
  const guest = await requireGuestSession(request);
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
  let client;
  try {
    const body = await request.json();
    if (!['own_items', 'equal', 'custom'].includes(body.mode)) return NextResponse.json({ error: 'Modo de división inválido' }, { status: 400 });
    client = await getPoolClient();
    await client.query('BEGIN');
    await lockGuestServiceSession(client, guest);
    const guests = await client.query<{ id: string; ownTotal: number }>(
      `SELECT su.id, COALESCE(SUM(oi.current_quantity * oi.unit_price), 0)::float8 AS "ownTotal"
       FROM session_users su LEFT JOIN orders o ON o.user_id = su.id AND o.status <> 'cancelled'
       LEFT JOIN order_items oi ON oi.order_id = o.id WHERE su.session_id = $1 GROUP BY su.id`, [guest.sessionId]
    );
    const total = guests.rows.reduce((sum, row) => sum + Number(row.ownTotal), 0);
    const existing = await client.query("SELECT id FROM bill_splits WHERE session_id = $1 AND archived_at IS NULL AND status IN ('requested', 'acknowledged')", [guest.sessionId]);
    if (existing.rowCount) {
      await client.query('ROLLBACK');
      return NextResponse.json({ error: 'Ya existe una solicitud de cobro activa para esta mesa.' }, { status: 409 });
    }
    const participants = splitTotal(body.mode as BillSplitMode, guests.rows, total, guest.guestId, body.participants);
    const split = await client.query<{ id: string }>(
      `INSERT INTO bill_splits (restaurant_id, session_id, requested_by, mode, total) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [guest.restaurantId, guest.sessionId, guest.guestId, body.mode, total]
    );
    for (const participant of participants) await client.query(
      'INSERT INTO bill_split_participants (bill_split_id, session_user_id, amount) VALUES ($1, $2, $3)', [split.rows[0].id, participant.guestId, participant.amount]
    );
    await client.query('COMMIT');
    return NextResponse.json({ data: { id: split.rows[0].id, total, participants } }, { status: 201 });
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => undefined);
    if (error instanceof ServiceError) return NextResponse.json({ error: error.message }, { status: error.status });
    return NextResponse.json({ error: error instanceof Error && error.message === 'INVALID_SPLIT' ? 'La división no coincide con el total de la mesa' : 'No se pudo solicitar la cuenta' }, { status: 400 });
  } finally { client?.release(); }
}
