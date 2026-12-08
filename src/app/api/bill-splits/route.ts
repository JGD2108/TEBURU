import { NextResponse } from 'next/server';
import { getPoolClient, query } from '@/lib/db';
import { assertServiceActor, isServiceId, lockDeliverySessions, ServiceError } from '@/lib/deliveries';
import { isAuthorizationFailure, requireRole } from '@/lib/auth';

export async function GET(request: Request) {
  const staff = await requireRole(request, 'admin', 'waiter');
  if (isAuthorizationFailure(staff)) return staff;
  const { rows } = await query(
    `SELECT bs.id, bs.status, bs.mode, bs.total, bs.created_at, t.table_number,
      json_agg(json_build_object('name', su.name, 'amount', bsp.amount) ORDER BY su.joined_at) AS participants
     FROM bill_splits bs JOIN sessions s ON s.id = bs.session_id JOIN tables t ON t.id = s.table_id
     JOIN bill_split_participants bsp ON bsp.bill_split_id = bs.id JOIN session_users su ON su.id = bsp.session_user_id
     WHERE bs.restaurant_id = $1 AND s.status = 'active' AND bs.archived_at IS NULL AND bs.status IN ('requested', 'acknowledged')
       AND ($2::text = 'admin' OR s.waiter_id = $3)
     GROUP BY bs.id, t.table_number ORDER BY bs.created_at DESC`, [staff.restaurantId, staff.role, staff.userId]
  );
  return NextResponse.json({ data: rows });
}

export async function PATCH(request: Request) {
  const staff = await requireRole(request, 'admin', 'waiter');
  if (isAuthorizationFailure(staff)) return staff;
  const { id, status } = await request.json().catch(() => ({})) ?? {};
  if (!isServiceId(id) || !['acknowledged', 'completed', 'cancelled'].includes(status)) {
    return NextResponse.json({ error: 'Actualización inválida' }, { status: 400 });
  }
  const missing = () => NextResponse.json({ error: 'Solicitud no encontrada' }, { status: 404 });
  const client = await getPoolClient();
  try {
    await client.query('BEGIN');
    await assertServiceActor(client, staff);
    const { rows: [split] } = await client.query<{ session_id: string }>(
      'SELECT session_id FROM bill_splits WHERE id = $1 AND restaurant_id = $2', [id, staff.restaurantId],
    );
    const sessions = split && await lockDeliverySessions(client, staff.restaurantId, [split.session_id]);
    const session = sessions && sessions.get(split.session_id);
    if (!session || session.status !== 'active' || !session.tables.length ||
        (staff.role === 'waiter' && (session.waiter_id !== staff.userId ||
          session.tables.some((table) => table.assigned_waiter_id !== staff.userId)))) {
      await client.query('ROLLBACK');
      return missing();
    }
    const result = await client.query(
      `UPDATE bill_splits SET status = $1, updated_at = now()
       WHERE id = $2 AND restaurant_id = $3 AND archived_at IS NULL
         AND status IN ('requested', 'acknowledged') RETURNING id`,
      [status, id, staff.restaurantId],
    );
    await client.query('COMMIT');
    return result.rowCount ? NextResponse.json({ success: true }) : missing();
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    if (error instanceof ServiceError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error('Bill split update error:', error);
    return NextResponse.json({ error: 'No se pudo actualizar la solicitud' }, { status: 500 });
  } finally {
    client.release();
  }
}
