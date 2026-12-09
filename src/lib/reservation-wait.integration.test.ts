import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { expect, it } from 'vitest';
import { reservedTableIds } from './reservation-availability';
import { openTables } from './table-operations';

const url = process.env.RESERVATION_TEST_DATABASE_URL;
it.skipIf(!url)('protects an arrived group’s table after its planned end without blocking future bookings', async () => {
  const pool = new Pool({ connectionString: url });
  const client = await pool.connect();
  const schema = `wait_test_${randomUUID().replaceAll('-', '')}`;
  const restaurant = randomUUID(), table = randomUUID(), reservation = randomUUID();
  try {
    await client.query(`CREATE SCHEMA ${schema}`);
    await client.query(`SET search_path TO ${schema}`);
    await client.query(`CREATE TABLE tables (id uuid, restaurant_id uuid, table_number int, status text, current_session_id uuid, assigned_waiter_id uuid);
      CREATE TABLE table_reservations (id uuid, restaurant_id uuid, status text, starts_at timestamptz, ends_at timestamptz, waiting_since timestamptz);
      CREATE TABLE reservation_tables (reservation_id uuid, table_id uuid);
      CREATE TABLE restaurant_settings (restaurant_id uuid, reservation_early_open_minutes int, reservation_duration_minutes int, reservation_no_show_minutes int);
      CREATE TABLE sessions (id uuid, restaurant_id uuid, started_at timestamptz, status text);
      CREATE TABLE table_operation_events (id uuid, restaurant_id uuid, session_id uuid, reservation_id uuid, result text, operation text, created_at timestamptz);`);
    await client.query(`INSERT INTO tables VALUES ($1,$2,1,'available',NULL,NULL)`, [table, restaurant]);
    await client.query(`INSERT INTO table_reservations VALUES ($1,$2,'arrived',now()-interval '3 hours',now()-interval '1 hour',now()-interval '2 hours')`, [reservation, restaurant]);
    await client.query(`INSERT INTO reservation_tables VALUES ($1,$2)`, [reservation, table]);
    await client.query('BEGIN');
    await expect(openTables(client, { restaurantId: restaurant, role: 'admin', userId: randomUUID() } as never, [table], 'staff')).rejects.toMatchObject({ code: 'RESERVATION_ACTIVE' });
    const future = new Date(Date.now() + 60 * 60_000);
    await expect(reservedTableIds(client, restaurant, [table], future, new Date(future.getTime() + 60 * 60_000))).resolves.toEqual(new Set());
  } finally {
    await client.query('ROLLBACK');
    await client.query(`DROP SCHEMA ${schema} CASCADE`);
    client.release();
    await pool.end();
  }
});
