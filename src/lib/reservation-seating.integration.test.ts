import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { expect, it } from 'vitest';
import { addReservationSessionTables, changeReservationStatus, getReservationSeatingOptions, resizeReservationParty, seatReservation } from './table-operations';

const dbUrl = process.env.RESERVATION_TEST_DATABASE_URL;
it.skipIf(!dbUrl)('opens only one session when two staff members seat the same reservation concurrently', async () => {
  const pool = new Pool({ connectionString: dbUrl });
  const schema = `reservation_test_${randomUUID().replaceAll('-', '')}`;
  const setup = await pool.connect();
  try {
    await setup.query(`CREATE SCHEMA ${schema}`);
    await setup.query(`SET search_path TO ${schema}`);
    await setup.query(`CREATE TABLE tables (id uuid PRIMARY KEY, restaurant_id uuid, table_number int, status text, current_session_id uuid, assigned_waiter_id uuid, capacity int, access_code text);
      CREATE TABLE table_reservations (id uuid PRIMARY KEY, restaurant_id uuid, status text, party_size int, starts_at timestamptz, ends_at timestamptz, waiting_since timestamptz, arrived_at timestamptz, cancelled_at timestamptz, cancelled_by uuid, no_show_at timestamptz, released_at timestamptz, updated_at timestamptz, access_code text);
      CREATE TABLE reservation_tables (reservation_id uuid, table_id uuid);
      CREATE TABLE restaurant_settings (restaurant_id uuid, reservation_early_open_minutes int, reservation_no_show_minutes int);
      CREATE TABLE sessions (id uuid DEFAULT gen_random_uuid(), restaurant_id uuid, table_id uuid, status text, code text, waiter_id uuid, session_credential_hash text, session_credential_issued_at timestamptz, reservation_guest_limit int);
      CREATE TABLE session_tables (session_id uuid, table_id uuid, is_primary boolean);
      CREATE TABLE session_users (id uuid DEFAULT gen_random_uuid(), restaurant_id uuid, session_id uuid, name text);
      CREATE TABLE staff (user_id uuid, restaurant_id uuid);
      CREATE TABLE table_operation_events (restaurant_id uuid, actor_staff_id uuid, operation text, result text, table_ids uuid[], session_id uuid, reservation_id uuid, reason text, previous_state jsonb, next_state jsonb, metadata jsonb);`);
    const restaurantId = randomUUID(), reservationId = randomUUID(), tableId = randomUUID(), alternativeId = randomUUID(), userId = randomUUID();
    await setup.query(`INSERT INTO tables VALUES ($1,$2,1,'available',NULL,NULL,4,NULL)`, [tableId, restaurantId]);
    await setup.query(`INSERT INTO table_reservations (id, restaurant_id, status, party_size, starts_at, ends_at, access_code) VALUES ($1,$2,'arrived',4,now(),now()+interval '1 hour','123456')`, [reservationId, restaurantId]);
    await setup.query(`INSERT INTO reservation_tables VALUES ($1,$2)`, [reservationId, tableId]);
    const staff = { userId, restaurantId, role: 'admin' } as never;
    const otherWaiter = { userId: randomUUID(), restaurantId, role: 'waiter' } as never;
    await setup.query(`UPDATE tables SET assigned_waiter_id = $1 WHERE id = $2`, [userId, tableId]);
    await setup.query('BEGIN');
    await expect(seatReservation(setup, otherWaiter, reservationId)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await setup.query('ROLLBACK');
    await setup.query(`UPDATE table_reservations SET status = 'confirmed' WHERE id = $1`, [reservationId]);
    await setup.query('BEGIN');
    await expect(changeReservationStatus(setup, otherWaiter, reservationId, 'arrive')).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await setup.query('ROLLBACK');
    await setup.query(`UPDATE table_reservations SET status = 'arrived' WHERE id = $1`, [reservationId]);
    await setup.query('BEGIN');
    await expect(changeReservationStatus(setup, staff, reservationId, 'wait')).resolves.toMatchObject({ status: 'arrived', waiting_since: expect.any(Date) });
    await expect(changeReservationStatus(setup, staff, reservationId, 'withdraw')).resolves.toMatchObject({ status: 'completed', waiting_since: null });
    await setup.query('ROLLBACK');
    await setup.query(`INSERT INTO tables VALUES ($1,$2,2,'available',NULL,$3,4,NULL)`, [alternativeId, restaurantId, userId]);
    await setup.query('BEGIN');
    await expect(changeReservationStatus(setup, staff, reservationId, 'wait')).resolves.toMatchObject({ waiting_since: expect.any(Date) });
    await expect(seatReservation(setup, staff, reservationId, [alternativeId])).resolves.toMatchObject({ table_ids: [alternativeId], table_numbers: [2] });
    await setup.query('ROLLBACK');
    await setup.query('BEGIN');
    const earlierId = randomUUID();
    await setup.query(`INSERT INTO table_reservations (id, restaurant_id, status, party_size, starts_at, ends_at, waiting_since)
      VALUES ($1,$2,'arrived',4,now()-interval '3 hours',now()-interval '2 hours',now()-interval '3 hours')`, [earlierId, restaurantId]);
    await setup.query('INSERT INTO reservation_tables VALUES ($1,$2)', [earlierId, tableId]);
    await expect(seatReservation(setup, staff, reservationId)).rejects.toMatchObject({ code: 'RESERVATION_CONFLICT' });
    await expect(seatReservation(setup, staff, reservationId, [tableId], true)).rejects.toMatchObject({ code: 'RESERVATION_CONFLICT' });
    await expect(seatReservation(setup, staff, reservationId, undefined, true)).resolves.toMatchObject({ table_ids: [tableId] });
    await expect(changeReservationStatus(setup, staff, earlierId, 'withdraw')).resolves.toMatchObject({ status: 'completed' });
    await setup.query('ROLLBACK');
    await setup.query('BEGIN');
    const waiter = { userId, restaurantId, role: 'waiter' } as never;
    await expect(seatReservation(setup, waiter, reservationId)).resolves.toMatchObject({ session_id: expect.any(String) });
    await setup.query('ROLLBACK');
    await setup.query('BEGIN');
    await expect(resizeReservationParty(setup, waiter, reservationId, 6)).resolves.toMatchObject({ party_size: 6 });
    await expect(getReservationSeatingOptions(setup, waiter, reservationId)).resolves.toMatchObject({
      suggested_table_ids: expect.arrayContaining([tableId, alternativeId]),
    });
    await expect(seatReservation(setup, waiter, reservationId)).rejects.toMatchObject({ code: 'TABLE_UNAVAILABLE' });
    await expect(seatReservation(setup, waiter, reservationId, [tableId], false, 5)).rejects.toMatchObject({ code: 'TABLE_UNAVAILABLE' });
    const partiallySeated = await seatReservation(setup, waiter, reservationId, [tableId], false, 4);
    expect(partiallySeated).toMatchObject({
      session_id: expect.any(String), table_ids: [tableId], seated_count: 4, waiting_count: 2,
    });
    await expect(seatReservation(setup, waiter, reservationId, [alternativeId], false, 2)).rejects.toMatchObject({ code: 'RESERVATION_STATE_INVALID' });
    await expect(addReservationSessionTables(setup, otherWaiter, reservationId, [alternativeId])).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(addReservationSessionTables(setup, waiter, reservationId, [alternativeId])).resolves.toMatchObject({
      session_id: partiallySeated.session_id, table_ids: expect.arrayContaining([tableId, alternativeId]), seated_count: 6, waiting_count: 0,
    });
    await expect(addReservationSessionTables(setup, waiter, reservationId, [alternativeId])).resolves.toMatchObject({
      session_id: partiallySeated.session_id, waiting_count: 0,
    });
    await setup.query('ROLLBACK');
    const run = async () => {
      const client = await pool.connect();
      try {
        await client.query(`SET search_path TO ${schema}`);
        await client.query('BEGIN');
        const result = await seatReservation(client, staff, reservationId);
        await client.query('COMMIT');
        return result;
      } catch (error) { await client.query('ROLLBACK'); throw error; }
      finally { client.release(); }
    };
    const results = await Promise.allSettled([run(), run()]);
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter(r => r.status === 'rejected')).toHaveLength(1);
    expect((await setup.query('SELECT count(*)::int AS count FROM sessions')).rows[0].count).toBe(1);
  } finally {
    await setup.query('ROLLBACK');
    await setup.query(`DROP SCHEMA ${schema} CASCADE`);
    setup.release();
    await pool.end();
  }
});
