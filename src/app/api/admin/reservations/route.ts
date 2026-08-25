import { NextResponse } from 'next/server';
import { getPoolClient } from '@/lib/db';
import { isAuthorizationFailure, requireRole } from '@/lib/auth';
import { createOrUpdateReservation } from '@/lib/table-operations';
import { TableOperationError } from '@/lib/table-operations-types';

export async function POST(request: Request) {
  const staff = await requireRole(request, 'admin');
  if (isAuthorizationFailure(staff)) return staff;
  let client;
  try {
    const body = await request.json();
    client = await getPoolClient(); await client.query('BEGIN');
    const result = await createOrUpdateReservation(client, staff, { ...body, table_ids: body.table_ids, party_size: Number(body.party_size) }, body.id);
    await client.query('COMMIT');
    return NextResponse.json({ success: true, data: result });
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => undefined);
    if (error instanceof TableOperationError) return NextResponse.json({ error: error.message || 'No se pudo guardar la reserva', code: error.code }, { status: error.code === 'FORBIDDEN' ? 403 : error.code === 'INVALID_INPUT' ? 400 : 409 });
    console.error('Reservation API error:', error);
    return NextResponse.json({ error: 'No se pudo guardar la reserva' }, { status: 500 });
  } finally { client?.release(); }
}

export async function GET(request: Request) {
  const staff = await requireRole(request, 'admin');
  if (isAuthorizationFailure(staff)) return staff;
  const result = await (await import('@/lib/db')).query(`SELECT r.id, r.customer_name, r.customer_contact, r.party_size, r.starts_at, r.ends_at, r.status, r.notes, ARRAY_AGG(t.table_number ORDER BY t.table_number) AS table_numbers FROM table_reservations r JOIN reservation_tables rt ON rt.reservation_id = r.id JOIN tables t ON t.id = rt.table_id WHERE r.restaurant_id = $1 GROUP BY r.id ORDER BY r.starts_at`, [staff.restaurantId]);
  return NextResponse.json({ success: true, data: result.rows });
}

export async function DELETE(request: Request) {
  const staff = await requireRole(request, 'admin');
  if (isAuthorizationFailure(staff)) return staff;
  let client;
  try {
    const { id } = await request.json();
    if (typeof id !== 'string') return NextResponse.json({ error: 'Reserva inválida' }, { status: 400 });
    client = await getPoolClient(); await client.query('BEGIN');
    const updated = await client.query<{ id: string }>(`UPDATE table_reservations SET status = 'cancelled', cancelled_at = now(), cancelled_by = $1, updated_at = now() WHERE id = $2 AND restaurant_id = $3 AND status IN ('pending','confirmed') RETURNING id`, [staff.userId, id, staff.restaurantId]);
    if (!updated.rowCount) throw new TableOperationError('RESERVATION_NOT_FOUND');
    await client.query(`INSERT INTO table_operation_events (restaurant_id, actor_staff_id, operation, result, reservation_id, table_ids) SELECT $1, $2, 'reservation_cancelled', 'success', $3, ARRAY_AGG(table_id) FROM reservation_tables WHERE reservation_id = $3`, [staff.restaurantId, staff.userId, id]);
    await client.query('COMMIT');
    return NextResponse.json({ success: true });
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => undefined);
    if (error instanceof TableOperationError) return NextResponse.json({ error: 'Reserva no encontrada', code: error.code }, { status: 404 });
    return NextResponse.json({ error: 'No se pudo cancelar la reserva' }, { status: 500 });
  } finally { client?.release(); }
}
