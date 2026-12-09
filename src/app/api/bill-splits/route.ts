import { NextResponse } from 'next/server';
import { getPoolClient, query } from '@/lib/db';
import {
  assertAssignmentRevision, assertServiceActor, isServiceId, isServiceRevision, lockDeliverySessions,
  readServiceReceipt, ServiceError, staffMayAccessLockedSession, writeServiceReceipt,
} from '@/lib/deliveries';
import { isAuthorizationFailure, requireRole } from '@/lib/auth';

export async function GET(request: Request) {
  const staff = await requireRole(request, 'admin', 'waiter');
  if (isAuthorizationFailure(staff)) return staff;
  const { rows } = await query(
    `SELECT bs.id, bs.session_id, s.assignment_revision, bs.status, bs.mode, bs.total, bs.created_at, t.table_number,
      json_agg(json_build_object('name', su.name, 'amount', bsp.amount) ORDER BY su.joined_at) AS participants
     FROM bill_splits bs JOIN sessions s ON s.id = bs.session_id JOIN tables t ON t.id = s.table_id
     JOIN bill_split_participants bsp ON bsp.bill_split_id = bs.id JOIN session_users su ON su.id = bsp.session_user_id
     WHERE bs.restaurant_id = $1 AND s.restaurant_id = $1 AND t.restaurant_id = $1
       AND t.current_session_id = s.id AND s.status = 'active' AND bs.archived_at IS NULL AND bs.status IN ('requested', 'acknowledged')
       AND ($2::text = 'admin' OR (s.waiter_id = $3 AND NOT EXISTS (
         SELECT 1 FROM tables assigned
         WHERE assigned.restaurant_id = s.restaurant_id AND assigned.current_session_id = s.id
           AND assigned.assigned_waiter_id IS DISTINCT FROM $3
       )))
     GROUP BY bs.id, s.assignment_revision, t.table_number ORDER BY bs.created_at DESC`, [staff.restaurantId, staff.role, staff.userId]
  );
  return NextResponse.json({ data: rows });
}

export async function PATCH(request: Request) {
  const staff = await requireRole(request, 'admin', 'waiter');
  if (isAuthorizationFailure(staff)) return staff;
  const { id, session_id, assignment_revision, expected_status, status, operation_id } =
    await request.json().catch(() => null) ?? {};
  if (!isServiceId(id) || !isServiceId(session_id) || !isServiceId(operation_id) ||
      !isServiceRevision(assignment_revision) || !['requested', 'acknowledged'].includes(expected_status) ||
      !['acknowledged', 'completed', 'cancelled'].includes(status) || expected_status === status) {
    return NextResponse.json({ error: 'Actualización inválida' }, { status: 400 });
  }
  const missing = () => NextResponse.json({ error: 'Solicitud no encontrada' }, { status: 404 });
  const client = await getPoolClient();
  try {
    await client.query('BEGIN');
    await assertServiceActor(client, staff);
    const sessionId = session_id.toLowerCase();
    const targetId = id.toLowerCase();
    const sessions = await lockDeliverySessions(client, staff.restaurantId, [sessionId]);
    const session = sessions.get(sessionId);
    if (!session || !staffMayAccessLockedSession(staff, session)) {
      await client.query('ROLLBACK');
      return missing();
    }

    const key = {
      sessionId, targetId, operationId: operation_id.toLowerCase(), action: 'update_bill_split',
      request: { assignment_revision, expected_status, status },
    };
    const receipt = await readServiceReceipt(client, staff, key);
    if (receipt) {
      await client.query('COMMIT');
      return NextResponse.json(receipt);
    }
    if (session.status !== 'active' || !session.tables.length) {
      await client.query('ROLLBACK');
      return missing();
    }
    assertAssignmentRevision(session, assignment_revision);

    const { rows: [split] } = await client.query<{ status: string; archived_at: Date | null }>(
      'SELECT status, archived_at FROM bill_splits WHERE id = $1 AND restaurant_id = $2 AND session_id = $3 FOR UPDATE',
      [targetId, staff.restaurantId, sessionId],
    );
    if (!split || split.archived_at) {
      await client.query('ROLLBACK');
      return missing();
    }
    // The active status is the observed revision because these transitions cannot return to an earlier status.
    if (split.status !== expected_status) {
      throw new ServiceError(409, 'Cambió la solicitud de cobro. Actualiza el salón');
    }
    await client.query('UPDATE bill_splits SET status = $1, updated_at = now() WHERE id = $2', [status, targetId]);
    const response = { success: true, data: { id: targetId, session_id: sessionId, status } };
    await writeServiceReceipt(client, staff, key, response);
    await client.query('COMMIT');
    return NextResponse.json(response);
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    if (error instanceof ServiceError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error('Bill split update error:', error);
    return NextResponse.json({ error: 'No se pudo actualizar la solicitud' }, { status: 500 });
  } finally {
    client.release();
  }
}
