import { NextResponse } from 'next/server';
import { getPoolClient } from '@/lib/db';
import { isAuthorizationFailure, requireRole } from '@/lib/auth';
import { isServiceId, ServiceError } from '@/lib/deliveries';
import { parseKitchenTarget, updateKitchenItems } from '@/lib/kitchen-service';

export async function POST(request: Request) {
  const staff = await requireRole(request, 'admin', 'kitchen');
  if (isAuthorizationFailure(staff)) return staff;

  const { items, status, operation_id } = await request.json().catch(() => null) ?? {};
  const invalid = () => NextResponse.json({ error: 'Actualización masiva inválida' }, { status: 400 });
  if (!Array.isArray(items) || items.length < 1 || items.length > 100 ||
      (status !== 'preparing' && status !== 'ready') || !isServiceId(operation_id)) return invalid();
  const targets = items.map(parseKitchenTarget).filter((item) => item !== null);
  if (targets.length !== items.length || new Set(targets.map((item) => item.item_id)).size !== items.length) return invalid();

  let client;
  try {
    client = await getPoolClient();
    await client.query('BEGIN');
    const result = await updateKitchenItems(client, staff, targets, { status }, operation_id, true);
    await client.query('COMMIT');
    return NextResponse.json(result);
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => undefined);
    if (error instanceof ServiceError) {
      return NextResponse.json({ error: error.status === 409 ? 'Una comanda cambió. El lote no se aplicó' : error.message }, { status: error.status });
    }
    console.error('KDS bulk update error:', error);
    return NextResponse.json({ error: 'No se pudo actualizar el lote' }, { status: 500 });
  } finally {
    client?.release();
  }
}
