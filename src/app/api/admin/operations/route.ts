import { NextResponse } from 'next/server';
import { getPoolClient } from '@/lib/db';
import { isAuthorizationFailure, requireRole } from '@/lib/auth';
import { evaluateReservationLifecycle } from '@/lib/table-operations';
import { getOperationalProjection } from '@/lib/operational-projection';

/**
 * Canonical detailed projection for the operational board. A session only
 * appears when a currently active restaurant table points at it, which keeps
 * closed and orphaned orders out of every operational consumer.
 */
export async function GET(request: Request) {
  const staff = await requireRole(request, 'admin', 'waiter');
  if (isAuthorizationFailure(staff)) return staff;
  let client;
  try {
    client = await getPoolClient(); await client.query('BEGIN');
    await evaluateReservationLifecycle(client, staff.restaurantId);
    const [groups, warnings] = await Promise.all([
      getOperationalProjection(client, staff.restaurantId),
      client.query(`SELECT id, reservation_id, table_ids, kind, created_at FROM table_reservation_warnings WHERE restaurant_id = $1 AND acknowledged_at IS NULL ORDER BY created_at DESC`, [staff.restaurantId]),
    ]);
    await client.query('COMMIT');
    return NextResponse.json({ success: true, data: { active_groups: groups, warnings: warnings.rows } });
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => undefined);
    console.error('Operational projection error:', error);
    return NextResponse.json({ error: 'No se pudo cargar la proyección operativa' }, { status: 500 });
  } finally { client?.release(); }
}
