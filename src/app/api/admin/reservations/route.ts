import { NextResponse } from 'next/server';
import { getPoolClient, query } from '@/lib/db';
import { isAuthorizationFailure, requireRole } from '@/lib/auth';
import { addReservationSessionTables, changeReservationStatus, correctReservationArrival, createOrUpdateReservation, getReservationSeatingOptions, resizeReservationParty, seatReservation } from '@/lib/table-operations';
import { TableOperationError } from '@/lib/table-operations-types';

export async function POST(request: Request) {
  const staff = await requireRole(request, 'admin', 'waiter');
  if (isAuthorizationFailure(staff)) return staff;
  let client;
  try {
    const body = await request.json();
    client = await getPoolClient(); await client.query('BEGIN');
    const input = { ...body, party_size: Number(body.party_size) };
    // datetime-local values have no offset: interpret them in the restaurant,
    // not in the server or the staff member's browser timezone.
    for (const field of ['starts_at', 'ends_at'] as const) {
      if (typeof input[field] === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(input[field])) {
        const converted = await client.query<{ instant: Date; valid: boolean }>(`SELECT ($2::timestamp AT TIME ZONE reservation_timezone) AS instant,
          (($2::timestamp AT TIME ZONE reservation_timezone) AT TIME ZONE reservation_timezone) = $2::timestamp AS valid
          FROM restaurant_settings WHERE restaurant_id = $1 FOR SHARE`, [staff.restaurantId, input[field]]);
        if (!converted.rows[0]?.valid) throw new TableOperationError('INVALID_INPUT', 'La fecha u hora no es válida en la zona del restaurante.');
        input[field] = converted.rows[0].instant.toISOString();
      }
    }
    const result = await createOrUpdateReservation(client, staff, input, body.id);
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
  const seatingId = new URL(request.url).searchParams.get('seating');
  if (seatingId !== null) {
    const client = await getPoolClient();
    try {
      return NextResponse.json({ success: true, data: await getReservationSeatingOptions(client, staff, seatingId) });
    } catch (error) {
      if (error instanceof TableOperationError) return reservationActionError(error);
      return NextResponse.json({ error: 'No se pudieron consultar las mesas disponibles.' }, { status: 500 });
    } finally { client.release(); }
  }
  const result = await query(`
    SELECT r.id, r.customer_name, r.customer_contact, r.party_size, r.starts_at, r.ends_at, r.uses_default_duration, r.status, r.notes, r.access_code,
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
    await changeReservationStatus(client, staff, id, 'cancel');
    await client.query('COMMIT');
    return NextResponse.json({ success: true });
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => undefined);
    if (error instanceof TableOperationError) return NextResponse.json({ error: 'Reserva no encontrada', code: error.code }, { status: error.code === 'FORBIDDEN' ? 403 : 404 });
    return NextResponse.json({ error: 'No se pudo cancelar la reserva' }, { status: 500 });
  } finally { client?.release(); }
}

export async function PATCH(request: Request) {
  const staff = await requireRole(request, 'admin', 'waiter');
  if (isAuthorizationFailure(staff)) return staff;
  let client;
  try {
    const { id, action, table_ids, accept_waiting_conflict, party_size, initially_seated, actual_arrival_at } = await request.json();
    client = await getPoolClient(); await client.query('BEGIN');
    let data;
    switch (action) {
      case 'correct_arrival':
        data = await correctReservationArrival(client, staff, id, actual_arrival_at);
        break;
      case 'seat':
        data = await seatReservation(client, staff, id, table_ids, accept_waiting_conflict === true, initially_seated);
        break;
      case 'resize_party':
        data = await resizeReservationParty(client, staff, id, party_size);
        break;
      case 'add_session_tables':
        data = await addReservationSessionTables(client, staff, id, table_ids);
        break;
      case 'arrive': case 'wait': case 'withdraw': case 'confirm': case 'reject':
        data = await changeReservationStatus(client, staff, id, action);
        break;
      default:
        throw new TableOperationError('INVALID_INPUT');
    }
    await client.query('COMMIT');
    return NextResponse.json({ success: true, data });
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => undefined);
    if (error instanceof TableOperationError) return reservationActionError(error);
    return NextResponse.json({ error: 'No se pudo realizar la acción.' }, { status: 500 });
  } finally { client?.release(); }
}

function reservationActionError(error: TableOperationError) {
  const invalid = error.code === 'INVALID_INPUT';
  return NextResponse.json({
    error: invalid && error.message !== error.code ? error.message : 'No se pudo realizar la acción. Comprueba el estado y la disponibilidad de las mesas.',
    code: error.code,
  }, { status: error.code === 'FORBIDDEN' ? 403 : invalid ? 400 : 409 });
}
