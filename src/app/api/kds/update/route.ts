import { NextResponse } from 'next/server';
import { getPoolClient } from '@/lib/db';
import { isAuthorizationFailure, requireRole } from '@/lib/auth';
import { isServiceId, ServiceError } from '@/lib/deliveries';
import { parseKitchenChange, parseKitchenTarget, updateKitchenItems } from '@/lib/kitchen-service';

export async function POST(request: Request) {
  const staff = await requireRole(request, 'admin', 'kitchen');
  if (isAuthorizationFailure(staff)) return staff;

  const payload = await request.json().catch(() => null);
  const target = parseKitchenTarget(payload);
  const change = payload ? parseKitchenChange(payload) : null;
  if (!target || !change || !isServiceId(payload.operation_id)) {
    return NextResponse.json({ error: 'Actualización de platillo inválida' }, { status: 400 });
  }

  let client;
  try {
    client = await getPoolClient();
    await client.query('BEGIN');
    const result = await updateKitchenItems(client, staff, [target], change, payload.operation_id);
    await client.query('COMMIT');
    return NextResponse.json(result);
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => undefined);
    if (error instanceof ServiceError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error('KDS item update error:', error);
    return NextResponse.json({ error: 'No se pudo actualizar el platillo' }, { status: 500 });
  } finally {
    client?.release();
  }
}
