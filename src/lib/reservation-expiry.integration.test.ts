import { randomUUID } from 'node:crypto';
import { Pool, type PoolClient } from 'pg';
import { expect, it } from 'vitest';
import { reservedTableIds } from './reservation-availability';
import { changeReservationStatus, correctReservationArrival, openTables } from './table-operations';

const url = process.env.RESERVATION_LIFECYCLE_TEST_DATABASE_URL;

async function withRestaurant(run: (client: PoolClient, restaurantId: string, tableId: string, pool: Pool) => Promise<void>) {
  const pool = new Pool({ connectionString: url });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const restaurantId = randomUUID(), tableId = randomUUID();
    await client.query("INSERT INTO restaurants (id, name, slug) VALUES ($1, 'Expiry integration', $1::uuid::text)", [restaurantId]);
    await client.query('INSERT INTO tables (id, restaurant_id, table_number) VALUES ($1, $2, 1)', [tableId, restaurantId]);
    await run(client, restaurantId, tableId, pool);
  } finally {
    await client.query('ROLLBACK');
    client.release();
    await pool.end();
  }
}

async function addReservation(client: PoolClient, restaurantId: string, tableId: string, startsAt: string, status = 'confirmed') {
  const id = randomUUID();
  await client.query(`INSERT INTO table_reservations (id, restaurant_id, customer_name, party_size, starts_at, ends_at, status, arrived_at)
    VALUES ($1, $2, 'Expiry integration group', 2, $3::timestamptz, $3::timestamptz + interval '1 hour', $4,
      CASE WHEN $4 = 'arrived' THEN $3::timestamptz END)`, [id, restaurantId, startsAt, status]);
  await client.query('INSERT INTO reservation_tables (reservation_id, table_id) VALUES ($1, $2)', [id, tableId]);
  return id;
}

it.skipIf(!url)('expires only unarrived reservations after the inclusive limit and releases protection once', async () => {
  await withRestaurant(async (client, restaurant, table) => {
    const startsAt = '2030-01-01T18:00:00Z';
    const reservation = await addReservation(client, restaurant, table, startsAt, 'pending');
    const reserved = () => reservedTableIds(client, restaurant, [table], new Date(startsAt), new Date('2030-01-01T19:00:00Z'));
    const expire = async (instant: string) => (await client.query(
      'SELECT public.expire_reservations($1, $2) AS expired', [instant, restaurant],
    )).rows[0].expired;

    await expect(reserved()).resolves.toEqual(new Set([table]));
    await expect(expire('2030-01-01T18:29:59.999999Z')).resolves.toBe(0);
    await expect(expire('2030-01-01T18:30:00Z')).resolves.toBe(0);
    await expect(expire('2030-01-01T18:30:00.000001Z')).resolves.toBe(1);
    await expect(reserved()).resolves.toEqual(new Set());
    await expect(expire('2030-01-01T18:31:00Z')).resolves.toBe(0);
    const { rows } = await client.query(`
      SELECT r.status, r.no_show_at = r.released_at AS released, e.operation, e.actor_staff_id, e.table_ids, e.metadata
      FROM table_reservations r JOIN table_operation_events e ON e.reservation_id = r.id
      WHERE r.id = $1`, [reservation]);
    expect(rows).toEqual([{
      status: 'no_show', released: true, operation: 'reservation_no_show', actor_staff_id: null,
      table_ids: [table], metadata: { source: 'automatic_expiry' },
    }]);
    const arrived = await addReservation(client, restaurant, table, startsAt, 'arrived');
    await expect(expire('2030-01-01T18:31:00Z')).resolves.toBe(0);
    await expect(client.query('SELECT status FROM table_reservations WHERE id = $1', [arrived])).resolves.toMatchObject({
      rows: [{ status: 'arrived' }],
    });
  });
});

it.skipIf(!url)('protects a short reservation through the inclusive arrival tolerance', async () => {
  await withRestaurant(async (client, restaurant, table) => {
    const staff = { role: 'admin', userId: randomUUID(), restaurantId: restaurant, name: 'Ada', isPlatformAdmin: false } as const;
    const { rows: [clock] } = await client.query(`
      SELECT (now() - interval '30 minutes')::text AS starts_at,
        date_trunc('milliseconds', now() + interval '2 hours') AS future_deadline`);
    const current = await addReservation(client, restaurant, table, clock.starts_at, 'confirmed');
    await client.query("UPDATE table_reservations SET ends_at = starts_at + interval '1 minute' WHERE id = $1", [current]);
    await expect(openTables(client, staff, [table], 'staff')).rejects.toMatchObject({ code: 'RESERVATION_ACTIVE' });
    await expect(client.query('SELECT expire_reservations(now(), $1) AS expired', [restaurant]))
      .resolves.toMatchObject({ rows: [{ expired: 0 }] });
    await expect(client.query("SELECT expire_reservations(now() + interval '1 microsecond', $1) AS expired", [restaurant]))
      .resolves.toMatchObject({ rows: [{ expired: 1 }] });
    await expect(openTables(client, staff, [table], 'staff')).resolves.toMatchObject({ reused: false });

    const deadline: Date = clock.future_deadline;
    const future = await addReservation(client, restaurant, table, new Date(deadline.valueOf() - 30 * 60_000).toISOString(), 'pending');
    await client.query("UPDATE table_reservations SET ends_at = starts_at + interval '1 minute' WHERE id = $1", [future]);
    const startsAt = new Date(deadline.valueOf() + 15 * 60_000);
    const endsAt = new Date(startsAt.valueOf() + 60 * 60_000);
    await expect(reservedTableIds(client, restaurant, [table], startsAt, endsAt)).resolves.toEqual(new Set([table]));
    await expect(reservedTableIds(client, restaurant, [table], new Date(startsAt.valueOf() + 1), endsAt)).resolves.toEqual(new Set());
  });
});

it.skipIf(!url)('shortening a restaurant tolerance expires old reservations immediately and enlarging it keeps the absence', async () => {
  await withRestaurant(async (client, restaurant, table) => {
    await client.query("INSERT INTO restaurant_settings (restaurant_id, name) VALUES ($1, 'Expiry integration')", [restaurant]);
    const { rows: [clock] } = await client.query("SELECT (now() - interval '20 minutes')::text AS starts_at");
    const id = await addReservation(client, restaurant, table, clock.starts_at);
    await client.query('UPDATE restaurant_settings SET reservation_no_show_minutes = 10 WHERE restaurant_id = $1', [restaurant]);
    await expect(client.query('SELECT status FROM table_reservations WHERE id = $1', [id])).resolves.toMatchObject({
      rows: [{ status: 'no_show' }],
    });
    await client.query('UPDATE restaurant_settings SET reservation_no_show_minutes = 45 WHERE restaurant_id = $1', [restaurant]);
    await expect(client.query('SELECT status FROM table_reservations WHERE id = $1', [id])).resolves.toMatchObject({
      rows: [{ status: 'no_show' }],
    });
  });
});

it.skipIf(!url)('credits a correction at the inclusive limit and waits without displacing the occupying group', async () => {
  await withRestaurant(async (client, restaurant, table) => {
    await client.query("INSERT INTO restaurant_settings (restaurant_id, name, reservation_timezone) VALUES ($1, 'Expiry integration', 'America/Bogota')", [restaurant]);
    const staffId = randomUUID();
    await client.query("INSERT INTO staff (user_id, restaurant_id, role, name) VALUES ($1, $2, 'waiter', 'Ada')", [staffId, restaurant]);
    const id = await addReservation(client, restaurant, table, '2020-01-01T18:00:00Z', 'no_show');
    const { rows: [session] } = await client.query("INSERT INTO sessions (restaurant_id, table_id, code) VALUES ($1, $2, '1234') RETURNING id", [restaurant, table]);
    await client.query("UPDATE tables SET current_session_id = $1, assigned_waiter_id = $2, status = 'occupied' WHERE id = $3", [session.id, staffId, table]);
    const staff = { role: 'waiter', userId: staffId, restaurantId: restaurant, name: 'Ada', isPlatformAdmin: false } as const;
    await expect(correctReservationArrival(client, staff, id, '2020-01-01T13:30')).resolves.toMatchObject({
      status: 'arrived', arrived_at: new Date('2020-01-01T18:30:00Z'), waiting_since: expect.any(Date), released_at: null,
    });
    const { rows: [evidence] } = await client.query(`
      SELECT e.actor_staff_id, e.created_at, e.metadata, t.current_session_id, s.status AS session_status
      FROM table_operation_events e JOIN tables t ON t.id = $2 JOIN sessions s ON s.id = t.current_session_id
      WHERE e.reservation_id = $1`, [id, table]);
    expect(evidence).toMatchObject({
      actor_staff_id: staffId, created_at: expect.any(Date),
      metadata: { source: 'arrival_correction', actual_arrival_at: '2020-01-01T18:30:00.000000Z' },
      current_session_id: session.id, session_status: 'active',
    });
    const late = await addReservation(client, restaurant, table, '2020-01-01T18:00:00Z', 'no_show');
    await expect(correctReservationArrival(client, staff, late, '2020-01-01T18:30:00.000001Z')).resolves.toMatchObject({
      status: 'no_show', arrived_at: null, waiting_since: null,
    });
    await expect(correctReservationArrival(client, { ...staff, restaurantId: randomUUID() }, late, '2020-01-01T13:30')).rejects.toMatchObject({
      code: 'RESERVATION_NOT_FOUND',
    });
    await expect(correctReservationArrival(client, { ...staff, userId: randomUUID() }, late, '2020-01-01T13:30')).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
  });
});

it.skipIf(!url)('keeps a concurrent timely arrival and emits only one absence for parallel expiry passes', async () => {
  await withRestaurant(async (client, restaurant, table, pool) => {
    const { rows: [clock] } = await client.query("SELECT (now() - interval '20 minutes')::text AS starts_at");
    const arriving = await addReservation(client, restaurant, table, clock.starts_at);
    const absent = await addReservation(client, restaurant, table, clock.starts_at);
    await client.query('COMMIT');
    const other = await pool.connect();
    try {
      await client.query('BEGIN');
      const staff = { role: 'admin', userId: randomUUID(), restaurantId: restaurant, name: 'Ada', isPlatformAdmin: false } as const;
      await changeReservationStatus(client, staff, arriving, 'arrive');

      const expire = async () => (await pool.query(
        "SELECT public.expire_reservations(now() + interval '30 minutes', $1) AS expired", [restaurant],
      )).rows[0].expired;
      const results = await Promise.all([expire(), expire()]);
      expect(results.sort()).toEqual([0, 1]);
      await client.query('COMMIT');
      await expect(expire()).resolves.toBe(0);
      const { rows } = await other.query(`
        SELECT reservation_id, operation FROM table_operation_events WHERE restaurant_id = $1`, [restaurant]);
      expect(rows).toEqual(expect.arrayContaining([
        { reservation_id: arriving, operation: 'reservation_arrived' },
        { reservation_id: absent, operation: 'reservation_no_show' },
      ]));
      expect(rows).toHaveLength(2);
    } finally {
      await client.query('ROLLBACK');
      await other.query('DELETE FROM table_reservations WHERE restaurant_id = $1', [restaurant]);
      await other.query('DELETE FROM restaurants WHERE id = $1', [restaurant]);
      other.release();
    }
  });
});

it.skipIf(!url)('admits a late group as a new visit through the usual table-opening rules', async () => {
  await withRestaurant(async (client, restaurant, table) => {
    const { rows: [clock] } = await client.query(`
      SELECT (now() - interval '40 minutes')::text AS starts_at,
        to_char((now() - interval '5 minutes') AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS late_arrival`);
    const id = await addReservation(client, restaurant, table, clock.starts_at);
    const staff = { role: 'admin', userId: randomUUID(), restaurantId: restaurant, name: 'Ada', isPlatformAdmin: false } as const;
    await expect(correctReservationArrival(client, staff, id, clock.late_arrival)).resolves.toMatchObject({
      status: 'no_show', arrived_at: null, waiting_since: null, actual_arrival_at: expect.any(String),
    });

    await client.query("UPDATE tables SET status = 'cleaning' WHERE id = $1", [table]);
    await expect(openTables(client, staff, [table], 'staff')).rejects.toMatchObject({ code: 'TABLE_UNAVAILABLE' });
    await client.query("UPDATE tables SET status = 'available' WHERE id = $1", [table]);
    await expect(openTables(client, staff, [table], 'staff')).resolves.toMatchObject({ reused: false, session_id: expect.any(String) });
    await expect(client.query('SELECT status FROM table_reservations WHERE id = $1', [id])).resolves.toMatchObject({
      rows: [{ status: 'no_show' }],
    });
  });
});
