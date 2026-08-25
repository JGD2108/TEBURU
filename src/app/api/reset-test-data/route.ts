import { NextResponse } from 'next/server';
import { getPoolClient } from '@/lib/db';
import { isAuthorizationFailure, requirePlatformRestaurantScope } from '@/lib/auth';

export async function POST(request: Request) {
  const staff = await requirePlatformRestaurantScope(request);
  if (isAuthorizationFailure(staff)) return staff;

  let client;
  try {
    client = await getPoolClient();
    await client.query('BEGIN');
    await client.query('DELETE FROM bill_splits WHERE restaurant_id = $1', [staff.restaurantId]);
    await client.query('DELETE FROM table_assignment_notifications WHERE restaurant_id = $1', [staff.restaurantId]);
    await client.query('DELETE FROM table_operation_events WHERE restaurant_id = $1', [staff.restaurantId]);
    await client.query('DELETE FROM table_reservation_warnings WHERE restaurant_id = $1', [staff.restaurantId]);
    await client.query('DELETE FROM reservation_tables WHERE reservation_id IN (SELECT id FROM table_reservations WHERE restaurant_id = $1)', [staff.restaurantId]);
    await client.query('DELETE FROM table_reservations WHERE restaurant_id = $1', [staff.restaurantId]);
    await client.query('DELETE FROM table_join_attempts WHERE table_id IN (SELECT id FROM tables WHERE restaurant_id = $1)', [staff.restaurantId]);
    await client.query('DELETE FROM guest_access_tokens WHERE session_id IN (SELECT id FROM sessions WHERE restaurant_id = $1)', [staff.restaurantId]);
    await client.query('DELETE FROM order_items WHERE restaurant_id = $1', [staff.restaurantId]);
    await client.query('DELETE FROM orders WHERE restaurant_id = $1', [staff.restaurantId]);
    await client.query('DELETE FROM session_users WHERE restaurant_id = $1', [staff.restaurantId]);
    await client.query('DELETE FROM sessions WHERE restaurant_id = $1', [staff.restaurantId]);
    await client.query(`
      UPDATE tables
      SET status = 'available', current_session_id = NULL,
          assigned_waiter_id = NULL, access_code = NULL, needs_attention = false
      WHERE restaurant_id = $1;
    `, [staff.restaurantId]);
    await client.query('COMMIT');
    return NextResponse.json({ success: true, message: 'Datos de prueba eliminados.' });
  } catch (error: unknown) {
    if (client) await client.query('ROLLBACK').catch(() => undefined);
    console.error('API reset error:', error);
    return NextResponse.json({ error: 'No se pudieron limpiar los datos de prueba' }, { status: 500 });
  } finally {
    client?.release();
  }
}
