import { NextResponse } from 'next/server';
import { isAuthorizationFailure, requireRole } from '@/lib/auth';
import { getPoolClient, query } from '@/lib/db';
import { assignGroup, parseUuid } from '@/lib/table-operations';
import { TableOperationError } from '@/lib/table-operations-types';

export async function GET(request: Request) {
  const staff = await requireRole(request, 'admin');
  if (isAuthorizationFailure(staff)) return staff;
  const [tables, settings, waiters] = await Promise.all([
    query('SELECT * FROM tables WHERE restaurant_id = $1 ORDER BY table_number', [staff.restaurantId]),
    query('SELECT logo_url, primary_color FROM restaurant_settings WHERE restaurant_id = $1', [staff.restaurantId]),
    query(`SELECT user_id, name, email FROM staff WHERE restaurant_id = $1 AND role = 'waiter' ORDER BY name NULLS LAST, email`, [staff.restaurantId]),
  ]);
  return NextResponse.json({ tables: tables.rows, settings: settings.rows[0] ?? null, waiters: waiters.rows });
}

export async function POST(request: Request) {
  const staff = await requireRole(request, 'admin');
  if (isAuthorizationFailure(staff)) return staff;
  const { table_number: rawTableNumber, capacity: rawCapacity } = await request.json();
  const tableNumber = Number(rawTableNumber);
  const capacity = Number(rawCapacity);
  if (!Number.isInteger(tableNumber) || tableNumber < 1 || !Number.isInteger(capacity) || capacity < 1 || capacity > 100) {
    return NextResponse.json({ error: 'Número y capacidad de mesa inválidos' }, { status: 400 });
  }
  try {
    const { rows } = await query(
      `INSERT INTO tables (restaurant_id, table_number, capacity, status) VALUES ($1, $2, $3, 'available') RETURNING *`,
      [staff.restaurantId, tableNumber, capacity]
    );
    return NextResponse.json({ data: rows[0] }, { status: 201 });
  } catch (error) {
    if ((error as { code?: string }).code === '23505') return NextResponse.json({ error: 'Esta mesa ya existe' }, { status: 409 });
    throw error;
  }
}

export async function PATCH(request: Request) {
  const staff = await requireRole(request, 'admin');
  if (isAuthorizationFailure(staff)) return staff;
  let client;
  try {
    const { id, assigned_waiter_id: rawWaiterId } = await request.json();
    const tableId = parseUuid(id);
    const waiterId = rawWaiterId === null ? null : parseUuid(rawWaiterId, 'waiter_id');
    client = await getPoolClient();
    await client.query('BEGIN');
    await assignGroup(client, staff, tableId, waiterId);
    const result = await client.query('SELECT * FROM tables WHERE id = $1 AND restaurant_id = $2', [tableId, staff.restaurantId]);
    await client.query('COMMIT');
    return NextResponse.json({ data: result.rows[0] });
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => undefined);
    if (error instanceof TableOperationError) {
      if (error.code === 'INVALID_WAITER') return NextResponse.json({ error: 'Mesero no encontrado' }, { status: 404 });
      if (error.code === 'TABLE_NOT_FOUND') return NextResponse.json({ error: 'Mesa no encontrada' }, { status: 404 });
      return NextResponse.json({ error: 'Datos de asignación inválidos' }, { status: error.code === 'INVALID_INPUT' ? 400 : 409 });
    }
    console.error('Table assignment error:', error);
    return NextResponse.json({ error: 'No se pudo cambiar la asignación' }, { status: 500 });
  } finally {
    client?.release();
  }
}


export async function DELETE(request: Request) {
  const staff = await requireRole(request, 'admin');
  if (isAuthorizationFailure(staff)) return staff;
  const id = new URL(request.url).searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'Falta la mesa' }, { status: 400 });
  const result = await query(`DELETE FROM tables WHERE id = $1 AND restaurant_id = $2 AND status = 'available' AND current_session_id IS NULL`, [id, staff.restaurantId]);
  return result.rowCount
    ? NextResponse.json({ success: true })
    : NextResponse.json({ error: 'Solo se puede eliminar una mesa disponible' }, { status: 409 });
}
