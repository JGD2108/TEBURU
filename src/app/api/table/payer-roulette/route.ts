import { randomInt } from 'node:crypto';
import { NextResponse } from 'next/server';
import { getPoolClient } from '@/lib/db';
import { isServiceId, ServiceError } from '@/lib/deliveries';
import { runGuestServiceOperation } from '@/lib/guest-service-operation';
import { isGuestFailure, requireGuestSession, requireGuestVisit } from '@/lib/guest-session';

type RouletteRow = { id: string; total: number; created_at: string; winner_id: string; winner_name: string; participants: unknown };

async function resultFor(client: Awaited<ReturnType<typeof getPoolClient>>, sessionId: string) {
  const { rows } = await client.query<RouletteRow>(`
    SELECT r.id, r.total::float8 AS total, r.created_at, winner.id AS winner_id, winner.name AS winner_name,
      COALESCE(json_agg(json_build_object('id', participant.id, 'name', participant.name) ORDER BY participant.joined_at)
        FILTER (WHERE participant.id IS NOT NULL), '[]'::json) AS participants
    FROM table_payer_roulette_results r
    JOIN session_users winner ON winner.id = r.winner_session_user_id
    LEFT JOIN table_payer_roulette_participants rp ON rp.roulette_result_id = r.id
    LEFT JOIN session_users participant ON participant.id = rp.session_user_id
    WHERE r.session_id = $1
    GROUP BY r.id, winner.id, winner.name`, [sessionId]);
  return rows[0] ?? null;
}

export async function GET(request: Request) {
  const guest = await requireGuestVisit(request);
  if (isGuestFailure(guest)) return guest;
  const client = await getPoolClient();
  try { return NextResponse.json({ data: await resultFor(client, guest.sessionId) }); }
  finally { client.release(); }
}

export async function POST(request: Request) {
  const guest = await requireGuestSession(request);
  if (isGuestFailure(guest)) return guest;
  try {
    const body = await request.json().catch(() => null);
    if (!Array.isArray(body?.participant_ids) || !body.participant_ids.length ||
        !(body.participant_ids as unknown[]).every(isServiceId)) {
      throw new ServiceError(400, 'Selecciona participantes válidos.');
    }
    const participantIds = [...new Set((body.participant_ids as string[]).map((id) => id.toLowerCase()))].sort();
    return await runGuestServiceOperation(guest, body, 'guest_spin_roulette', participantIds, async (client) => {
      const existing = await resultFor(client, guest.sessionId);
      if (existing) return { body: { data: existing, existing: true } };
      const participants = await client.query<{ id: string; name: string }>(
        `SELECT id, name FROM session_users
         WHERE session_id = $1 AND restaurant_id = $2 AND id = ANY($3::uuid[]) AND length(trim(name)) > 0`,
        [guest.sessionId, guest.restaurantId, participantIds],
      );
      if (participants.rowCount !== participantIds.length) {
        throw new ServiceError(400, 'Los participantes deben pertenecer a esta mesa y tener nombre.');
      }
      const totalResult = await client.query<{ total: number }>(
        `SELECT COALESCE(SUM(oi.current_quantity * oi.unit_price), 0)::float8 AS total
         FROM orders o JOIN order_items oi ON oi.order_id = o.id AND oi.restaurant_id = o.restaurant_id
         WHERE o.session_id = $1 AND o.restaurant_id = $2 AND o.status <> 'cancelled'`,
        [guest.sessionId, guest.restaurantId],
      );
      const winner = participants.rows[randomInt(participants.rows.length)];
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO table_payer_roulette_results (restaurant_id, session_id, initiated_by, winner_session_user_id, total)
         VALUES ($1,$2,$3,$4,$5) RETURNING id`,
        [guest.restaurantId, guest.sessionId, guest.guestId, winner.id, totalResult.rows[0].total],
      );
      for (const participant of participants.rows) {
        await client.query(
          'INSERT INTO table_payer_roulette_participants (roulette_result_id, session_user_id) VALUES ($1,$2)',
          [inserted.rows[0].id, participant.id],
        );
      }
      return { body: { data: await resultFor(client, guest.sessionId) }, status: 201 };
    });
  } catch (error) {
    if (error instanceof ServiceError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error('Payer roulette failed', error);
    return NextResponse.json({ error: 'No se pudo girar la ruleta.' }, { status: 500 });
  }
}
