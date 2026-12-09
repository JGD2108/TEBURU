import { NextResponse } from 'next/server';
import { getPoolClient } from '@/lib/db';
import { createPublicReservation, reservationAlternatives, reservationProposal } from '@/lib/reservation-booking';
import { managePublicReservation } from '@/lib/reservation-management';
import { TableOperationError } from '@/lib/table-operations-types';

function visible(proposal: Awaited<ReturnType<typeof reservationProposal>>) {
  return { restaurant: proposal.venue.name, timezone: proposal.venue.reservation_timezone, starts_at: proposal.venue.starts_at, ends_at: proposal.venue.ends_at, tables: proposal.tables };
}
export async function POST(request: Request) {
  let client;
  try {
    const body = await request.json();
    client = await getPoolClient();
    await client.query('BEGIN');
    if (['view', 'cancel', 'change'].includes(body.action)) {
      const data = await managePublicReservation(client, body);
      await client.query('COMMIT');
      return NextResponse.json({ success: true, data });
    }
    if (body.action === 'preview') {
      const proposal = await reservationProposal(client, body);
      const alternatives = proposal.tables ? [] : await reservationAlternatives(client, body);
      await client.query('COMMIT');
      return NextResponse.json({ success: true, data: { ...visible(proposal), alternatives } });
    }
    if (body.action !== 'book') throw new TableOperationError('INVALID_INPUT');
    const result = await createPublicReservation(client, body);
    await client.query('COMMIT');
    if (result.conflict) return NextResponse.json({ error: 'La disponibilidad cambió. Consulta la nueva propuesta.', data: { ...visible(result.proposal), alternatives: result.alternatives } }, { status: 409 });
    return NextResponse.json({ success: true, data: { ...visible(result.proposal), id: result.id, access_code: result.access_code, management_token: result.management_token } });
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => undefined);
    if (error instanceof TableOperationError) return NextResponse.json({ error: error.message, code: error.code }, { status: ['TABLE_NOT_FOUND', 'RESERVATION_NOT_FOUND'].includes(error.code) ? 404 : error.code === 'RESERVATION_CONFLICT' || error.code === 'RESERVATION_STATE_INVALID' ? 409 : 400 });
    return NextResponse.json({ error: 'No se pudo consultar la reserva.' }, { status: 500 });
  } finally { client?.release(); }
}
