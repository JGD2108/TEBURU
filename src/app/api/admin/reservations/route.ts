import { NextResponse } from 'next/server';
import { getPoolClient, query } from '@/lib/db';
import { isAuthorizationFailure, requireRole } from '@/lib/auth';
import { changeReservationStatus, createOrUpdateReservation, seatReservation } from '@/lib/table-operations';
import { TableOperationError } from '@/lib/table-operations-types';

export async function POST(request: Request) {
  const staff = await requireRole(request, 'admin', 'waiter');
  if (isAuthorizationFailure(staff)) return staff;
  let client;
  try {
    const body = await request.json();
    client = await getPoolClient(); await client.query('BEGIN');
    const result = await createOrUpdateReservation(client, staff, { ...body, party_size: Number(body.party_size) }, body.id);
    await client.query('COMMIT');
    return NextResponse.json({ success: true, data: result });
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => undefined);
    if (error instanceof TableOperationError) return NextResponse.json({ error: error.message || 'No se pudo guardar la reserva', code: error.code }, { status: error.code === 'FORBIDDEN' ? 403 : error.code === 'INVALID_INPUT' ? 400 : 409 });
    return NextResponse.json({ error: 'No se pudo guardar la reserva' }, { status: 500 });
  } finally { client?.release(); }
}

export async function GET(request: Request) {
  const staff = await requireRole(request, 'admin', 'waiter');
  if (isAuthorizationFailure(staff)) return staff;
  const result = await query(`
    SELECT r.id, r.customer_name, r.customer_contact, r.party_size, r.starts_at, r.ends_at, r.status, r.notes, r.access_code,
      ARRAY_AGG(t.table_number ORDER BY t.table_number) AS table_numbers
    FROM table_reservations r
    JOIN reservation_tables rt ON rt.reservation_id = r.id
    JOIN tables t ON t.id = rt.table_id AND t.restaurant_id = r.restaurant_id
    WHERE r.restaurant_id = $1
      AND ($2 = 'admin' OR NOT EXISTS (
        SELECT 1 FROM reservation_tables own_rt JOIN tables own_t ON own_t.id = own_rt.table_id
        WHERE own_rt.reservation_id = r.id AND own_t.restaurant_id = r.restaurant_id AND own_t.assigned_waiter_id IS DISTINCT FROM $3
      ))
    GROUP BY r.id ORDER BY r.starts_at`, [staff.restaurantId, staff.role, staff.userId]);
  return NextResponse.json({ success: true, data: result.rows });
}

export async function DELETE(request: Request) {
  const staff = await requireRole(request, 'admin', 'waiter');
  if (isAuthorizationFailure(staff)) return staff;
  let client;
  try {
    const { id } = await request.json();
    if (typeof id !== 'string') return NextResponse.json({ error: 'Reserva inválida' }, { status: 400 });
    client = await getPoolClient(); await client.query('BEGIN');
    const updated = await client.query(`UPDATE table_reservations SET status = 'cancelled', cancelled_at = now(), cancelled_by = $1, updated_at = now() WHERE id = $2 AND restaurant_id = $3 AND status IN ('pending','confirmed') RETURNING id`, [staff.userId, id, staff.restaurantId]);
    if (!updated.rowCount) throw new TableOperationError('RESERVATION_NOT_FOUND');
    await client.query('COMMIT');
    return NextResponse.json({ success: true });
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => undefined);
    if (error instanceof TableOperationError) return NextResponse.json({ error: 'Reserva no encontrada', code: error.code }, { status: 404 });
    return NextResponse.json({ error: 'No se pudo cancelar la reserva' }, { status: 500 });
  } finally { client?.release(); }
}

export async function PATCH(request: Request) {
  const staff = await requireRole(request, 'admin', 'waiter');
  if (isAuthorizationFailure(staff)) return staff;
  let client;
  try {
    const { id, action } = await request.json();
    client = await getPoolClient(); await client.query('BEGIN');
    const data = action === 'arrive' ? await changeReservationStatus(client, staff, id, 'arrive') : action === 'seat' ? await seatReservation(client, staff, id) : null;
    if (!data) throw new TableOperationError('INVALID_INPUT');
    await client.query('COMMIT');
    return NextResponse.json({ success: true, data });
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => undefined);
    if (error instanceof TableOperationError) return NextResponse.json({ error: 'No se pudo realizar la acci?n. Comprueba el estado y la disponibilidad de las mesas.', code: error.code }, { status: error.code === 'FORBIDDEN' ? 403 : 409 });
    return NextResponse.json({ error: 'No se pudo realizar la acci?n.' }, { status: 500 });
  } finally { client?.release(); }
}
