import { NextResponse } from 'next/server';
import { getPoolClient } from '@/lib/db';
import { isAuthorizationFailure, requireRole } from '@/lib/auth';
import { ServiceError } from '@/lib/deliveries';
import { applyServiceCorrection, parseServiceCorrection } from '@/lib/service-corrections';

export async function POST(request: Request) {
  const payload = await request.json().catch(() => null);
  const staff = payload?.kind === 'delivery'
    ? await requireRole(request, 'waiter')
    : await requireRole(request, 'admin', 'kitchen');
  if (isAuthorizationFailure(staff)) return staff;

  const correction = payload && typeof payload === 'object' ? parseServiceCorrection(payload) : null;
  if (!correction) return NextResponse.json({ error: 'Corrección inválida' }, { status: 400 });

  let client;
  try {
    client = await getPoolClient();
    await client.query('BEGIN');
    const receipt = await applyServiceCorrection(client, staff, correction);
    await client.query('COMMIT');
    return NextResponse.json(receipt);
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => undefined);
    if (error instanceof ServiceError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error('Service correction error:', error);
    return NextResponse.json({ error: 'No se pudo registrar la corrección' }, { status: 500 });
  } finally {
    client?.release();
  }
}
