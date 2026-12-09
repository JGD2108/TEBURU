import { NextResponse } from 'next/server';
import { getPoolClient } from '@/lib/db';
import { isAuthorizationFailure, requireRole } from '@/lib/auth';
import { ServiceError } from '@/lib/deliveries';
import { applyServiceDelivery, parseServiceDelivery } from '@/lib/service-delivery';

export async function handleServiceDelivery(request: Request, changeMode: boolean) {
  const staff = await requireRole(request, 'admin', 'waiter');
  if (isAuthorizationFailure(staff)) return staff;

  const payload = await request.json().catch(() => null);
  const action = parseServiceDelivery(payload ?? {}, changeMode);
  if (!action) return NextResponse.json({ error: 'Acción de entrega inválida' }, { status: 400 });

  let client;
  try {
    client = await getPoolClient();
    await client.query('BEGIN');
    const result = await applyServiceDelivery(client, staff, action);
    await client.query('COMMIT');
    return NextResponse.json(result);
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => undefined);
    if (error instanceof ServiceError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error('Order delivery error:', error);
    return NextResponse.json({ error: 'No se pudo actualizar la entrega' }, { status: 500 });
  } finally {
    client?.release();
  }
}
