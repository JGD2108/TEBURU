import { NextResponse } from 'next/server';
import { getPoolClient } from '@/lib/db';
import { createPublicReservation, reservationProposal } from '@/lib/reservation-booking';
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
    if (body.action === 'preview') {
      const proposal = await reservationProposal(client, body);
      await client.query('COMMIT');
      return NextResponse.json({ success: true, data: visible(proposal) });
    }
    if (body.action !== 'book') throw new TableOperationError('INVALID_INPUT');
    const result = await createPublicReservation(client, body);
    await client.query('COMMIT');
    if (result.conflict) return NextResponse.json({ error: 'La disponibilidad cambió. Consulta la nueva propuesta.', data: { ...visible(result.proposal), alternatives: result.alternatives } }, { status: 409 });
    return NextResponse.json({ success: true, data: { ...visible(result.proposal), id: result.id, access_code: result.access_code } });
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => undefined);
    if (error instanceof TableOperationError) return NextResponse.json({ error: error.message, code: error.code }, { status: error.code === 'TABLE_NOT_FOUND' ? 404 : 400 });
    return NextResponse.json({ error: 'No se pudo consultar la reserva.' }, { status: 500 });
  } finally { client?.release(); }
}
