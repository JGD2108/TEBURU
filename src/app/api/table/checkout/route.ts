import { NextResponse } from 'next/server';
import { getPoolClient } from '@/lib/db';
import { isAuthorizationFailure, requireRole } from '@/lib/auth';

export async function POST(request: Request) {
  const staff = await requireRole(request, 'admin', 'waiter');
  if (isAuthorizationFailure(staff)) return staff;
  let client;
  try {
    const { table_id: tableId } = await request.json();
    if (typeof tableId !== 'string') return NextResponse.json({ error: 'Falta el ID de la mesa' }, { status: 400 });
    client = await getPoolClient();
    await client.query('BEGIN');
    const locatedSession = await client.query<{ id: string }>(
      `SELECT s.id
       FROM tables t JOIN sessions s ON s.id = t.current_session_id
       WHERE t.id = $1 AND s.status = 'active' AND t.restaurant_id = $2 AND s.restaurant_id = $2`,
      [tableId, staff.restaurantId]
    );
    const sessionId = locatedSession.rows[0]?.id;
    if (!sessionId) throw new Error('FORBIDDEN_TABLE');
    // Use the same table-then-session locking order as self-assignment.
    const { rows: groupedTables } = await client.query<{ assigned_waiter_id: string | null }>(
      `SELECT assigned_waiter_id FROM tables
       WHERE current_session_id = $1 AND restaurant_id = $2
       ORDER BY id
       FOR UPDATE`,
      [sessionId, staff.restaurantId]
    );
    const activeSession = await client.query<{ id: string; waiter_id: string | null }>(
      `SELECT id, waiter_id FROM sessions
       WHERE id = $1 AND restaurant_id = $2 AND status = 'active'
       FOR UPDATE`,
      [sessionId, staff.restaurantId]
    );
    if (!activeSession.rowCount) throw new Error('FORBIDDEN_TABLE');
    if (staff.role === 'waiter' && (activeSession.rows[0].waiter_id !== staff.userId || groupedTables.some((table) => table.assigned_waiter_id !== staff.userId))) {
      throw new Error('FORBIDDEN_TABLE');
    }
    await client.query(`UPDATE sessions SET status = 'closed', ended_at = now() WHERE id = $1`, [sessionId]);
    await client.query(`UPDATE guest_access_tokens SET revoked_at = now() WHERE session_id = $1 AND revoked_at IS NULL`, [sessionId]);
    await client.query(
      `UPDATE tables SET status = 'available', current_session_id = NULL, access_code = NULL, needs_attention = false
       WHERE current_session_id = $1 AND restaurant_id = $2`,
      [sessionId, staff.restaurantId]
    );
    await client.query('COMMIT');
    return NextResponse.json({ success: true });
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => undefined);
    console.error('Checkout API error:', error);
    const forbidden = error instanceof Error && error.message === 'FORBIDDEN_TABLE';
    return NextResponse.json({ error: forbidden ? 'Mesa no encontrada o no asignada' : 'No se pudo cerrar la mesa' }, { status: forbidden ? 403 : 500 });
  } finally {
    client?.release();
  }
}
