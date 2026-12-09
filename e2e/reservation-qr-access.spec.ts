import { devices, expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { Client } from 'pg';

const databaseUrl = process.env.RESERVATION_TEST_DATABASE_URL;

async function withReservation(
  run: (database: Client, ids: { restaurant: string; reservation: string; main: string; sibling: string; other: string }) => Promise<void>,
) {
  const database = new Client({ connectionString: databaseUrl });
  await database.connect();
  const [restaurant, reservation, main, sibling, other] = Array.from({ length: 5 }, () => randomUUID());
  try {
    await database.query("INSERT INTO restaurants (id, name, slug) VALUES ($1,'Casa Teburu',$1::uuid::text)", [restaurant]);
    await database.query("INSERT INTO restaurant_settings (restaurant_id, name, reservation_early_open_minutes) VALUES ($1,'Casa Teburu',25)", [restaurant]);
    await database.query(
      'INSERT INTO tables (id, restaurant_id, table_number, capacity) SELECT id, $1, number, 2 FROM unnest($2::uuid[]) WITH ORDINALITY AS fixture(id, number)',
      [restaurant, [main, sibling, other]],
    );
    await database.query(`
      INSERT INTO table_reservations (id, restaurant_id, customer_name, party_size, starts_at, ends_at, status, access_code)
      VALUES ($1,$2,'Ana',4,now() + interval '24 minutes',now() + interval '114 minutes','confirmed','148037')`,
    [reservation, restaurant]);
    await database.query(
      'INSERT INTO reservation_tables (reservation_id, table_id) SELECT $1, unnest($2::uuid[])',
      [reservation, [main, sibling]],
    );
    await run(database, { restaurant, reservation, main, sibling, other });
  } finally {
    try {
      await database.query('DELETE FROM table_reservations WHERE restaurant_id = $1', [restaurant]);
      await database.query('DELETE FROM sessions WHERE restaurant_id = $1', [restaurant]);
      await database.query('DELETE FROM restaurants WHERE id = $1', [restaurant]);
    } finally {
      await database.end();
    }
  }
}

test('a reservation admits one first guest from its assigned tables and preserves a staff arrival', async ({ playwright, baseURL }) => {
  test.skip(!databaseUrl, 'Requires a dedicated migrated PostgreSQL database.');
  await withReservation(async (database, { restaurant, reservation, main, sibling, other }) => {
    const staffArrival = '2026-12-09T08:31:09.456Z';
    await database.query("UPDATE table_reservations SET status = 'arrived', arrived_at = $2 WHERE id = $1", [reservation, staffArrival]);
    const guests = await Promise.all(['Ana', 'Luis'].map(() => playwright.request.newContext({ baseURL })));
    try {
      const wrongTable = await guests[0].post('/api/table/scan', {
        data: { table_id: other, reservation_code: '148037', name: 'Ana' },
      });
      expect(wrongTable.status()).toBe(403);
      expect(wrongTable.headers()['set-cookie']).toBeUndefined();
      expect((await guests[0].get('/api/table/scan?table_id=' + main)).status()).toBe(200);
      const walkIn = await guests[0].post('/api/table/scan', { data: { table_id: main, name: 'Otra persona' } });
      expect(walkIn.status()).toBe(409);
      expect(await walkIn.json()).toMatchObject({ code: 'RESERVATION_ACTIVE' });

      const entries = await Promise.all([main, sibling].map((table, index) => guests[index].post('/api/table/scan', {
        data: { table_id: table, reservation_code: '148037', name: ['Ana', 'Luis'][index] },
      })));
      const cookieIndex = entries.findIndex((response) => response.headers()['set-cookie']);
      expect(cookieIndex, (await Promise.all(entries.map((response) => response.text()))).join(' | ')).toBeGreaterThanOrEqual(0);
      const waiting = entries[1 - cookieIndex];
      expect(await waiting.json()).toEqual({ success: true, data: { reservation_id: reservation, arrived: true } });
      expect(waiting.headers()['set-cookie']).toBeUndefined();

      const menuSession = await guests[cookieIndex].get('/api/table/session?table_id=' + main);
      const { session_id } = await menuSession.json();
      expect(menuSession.status()).toBe(200);
      expect(entries[cookieIndex].ok()).toBe(true);
      expect(await entries[cookieIndex].json()).toEqual({ success: true, table_id: [main, sibling][cookieIndex] });
      const pin = await guests[cookieIndex].get(`/api/table/session-pin?table_id=${main}&session_id=${session_id}`);
      expect(pin.status()).toBe(200);
      expect(await pin.json()).toEqual({ pin: expect.stringMatching(/^[0-9]{6}$/) });
      expect((await pin.json()).pin).not.toBe('148037');
      expect((await guests[1 - cookieIndex].get('/api/table/session?table_id=' + main)).status()).toBe(401);

      const { rows } = await database.query(`SELECT r.arrived_at, r.waiting_since,
        (SELECT count(*)::int FROM sessions WHERE restaurant_id = $2) AS sessions,
        (SELECT count(*)::int FROM session_users WHERE restaurant_id = $2) AS profiles,
        (SELECT count(*)::int FROM guest_access_tokens t JOIN sessions s ON s.id = t.session_id WHERE s.restaurant_id = $2) AS accesses,
        (SELECT array_agg(table_id ORDER BY table_id) FROM session_tables WHERE session_id = $3) AS tables
        FROM table_reservations r WHERE r.id = $1`, [reservation, restaurant, session_id]);
      expect(rows).toEqual([{ arrived_at: new Date(staffArrival), waiting_since: null, sessions: 1, profiles: 1, accesses: 1, tables: [main, sibling].sort() }]);
    } finally {
      await Promise.all(guests.map((guest) => guest.dispose()));
    }
  });
});

test('mobile diners open their reservation with a name and share their separate session PIN, including with a legacy reservation code', async ({ browser, baseURL }) => {
  test.skip(!databaseUrl, 'Requires a dedicated migrated PostgreSQL database.');
  await withReservation(async (database, { reservation, main, sibling, other }) => {
    const legacyCode = 'R00000000017';
    await database.query('UPDATE table_reservations SET access_code = $2 WHERE id = $1', [reservation, legacyCode]);
    const host = await browser.newContext({ ...devices['Pixel 7'], baseURL });
    const companion = await browser.newContext({ ...devices['Pixel 7'], baseURL });
    try {
      const first = await host.newPage();
      const second = await companion.newPage();

      await first.goto('/t/' + other);
      await first.getByRole('button', { name: 'Tengo una reserva' }).click();
      await first.getByLabel('Código de reserva').fill(legacyCode);
      await first.getByLabel('Tu nombre').fill('Ana');
      await first.getByRole('button', { name: 'Entrar con mi reserva' }).click();
      await expect(first.getByText('No se pudo validar el acceso a la mesa.', { exact: true })).toBeVisible();

      await first.goto('/t/' + main);
      await expect(first.getByRole('button', { name: 'Tengo una reserva' })).toBeVisible();
      await expect(first.getByRole('button', { name: 'Abrir mesa' })).toHaveCount(0);
      await first.getByRole('button', { name: 'Tengo una reserva' }).click();
      await first.getByLabel('Código de reserva').fill(legacyCode);
      await first.getByLabel('Tu nombre').fill('Ana');
      await first.getByRole('button', { name: 'Entrar con mi reserva' }).click();
      await expect(first.getByText('Hola, Ana', { exact: false })).toBeVisible();
      await expect(first).toHaveURL('/t/' + main + '/menu');
      const { rows: [arrival] } = await database.query('SELECT status, arrived_at FROM table_reservations WHERE id = $1', [reservation]);
      expect(arrival).toEqual({ status: 'arrived', arrived_at: expect.any(Date) });

      await first.getByRole('button', { name: 'Mesa', exact: true }).click();
      await first.getByRole('button', { name: 'Ver PIN de sesión' }).click();
      const pinStatus = first.getByRole('status').filter({ hasText: 'PIN de sesión' });
      await expect(pinStatus).toBeVisible();
      const pin = (await pinStatus.textContent())?.match(/\b\d{6}\b/)?.[0];
      expect(pin).toBeDefined();
      expect(pin).not.toBe(legacyCode);

      await second.goto('/t/' + sibling);
      await second.getByRole('button', { name: 'Unirme' }).click();
      await second.getByLabel('PIN de sesión').fill(pin!);
      await second.getByLabel('Tu nombre').fill('Luis');
      await second.getByRole('button', { name: 'Entrar al menú' }).click();
      await expect(second.getByText('Hola, Luis', { exact: false })).toBeVisible();
    } finally {
      await Promise.all([host.close(), companion.close()]);
    }
  });
});

test('before the configured protection a walk-in can open, then the occupied reservation records arrival', async ({ request }) => {
  test.skip(!databaseUrl, 'Requires a dedicated migrated PostgreSQL database.');
  await withReservation(async (database, { restaurant, reservation, main, sibling }) => {
    await database.query("UPDATE table_reservations SET starts_at = now() + interval '26 minutes' WHERE id = $1", [reservation]);
    const scan = await request.get('/api/table/scan?table_id=' + main);
    expect(await scan.json()).toEqual({ success: true, data: { state: 'available' } });
    const walkIn = await request.post('/api/table/scan', { data: { table_id: main, name: 'Luis' } });
    expect(walkIn.ok(), await walkIn.text()).toBe(true);
    const { session_id } = await (await request.get('/api/table/session?table_id=' + main)).json();
    const { pin } = await (await request.get(`/api/table/session-pin?table_id=${main}&session_id=${session_id}`)).json();

    await database.query("UPDATE table_reservations SET starts_at = now() + interval '24 minutes' WHERE id = $1", [reservation]);
    expect(await (await request.get('/api/table/scan?table_id=' + main)).json()).toEqual({ success: true, data: { state: 'active' } });
    expect(await (await request.get('/api/table/scan?table_id=' + sibling)).json()).toEqual({ success: true, data: { state: 'reserved' } });
    const join = await request.post('/api/table/join', { data: { table_id: main, code: pin, name: 'Compañera de Luis' } });
    expect(join.ok(), await join.text()).toBe(true);
    const blockedReservation = await request.post('/api/table/scan', {
      data: { table_id: sibling, reservation_code: '148037', name: 'Ana' },
    });
    expect(await blockedReservation.json()).toEqual({ success: true, data: { reservation_id: reservation, arrived: true } });
    expect(blockedReservation.headers()['set-cookie']).toBeUndefined();

    const { rows } = await database.query(`SELECT r.status,
      (SELECT array_agg(name ORDER BY name) FROM session_users WHERE restaurant_id = $2) AS profiles,
      (SELECT array_agg(id) FROM sessions WHERE restaurant_id = $2) AS sessions
      FROM table_reservations r WHERE r.id = $1`, [reservation, restaurant]);
    expect(rows).toEqual([{ status: 'arrived', profiles: ['Compañera de Luis', 'Luis'], sessions: [session_id] }]);
  });
});

test('reservation attempts are limited before checking a correct code across the assigned tables', async ({ request }) => {
  test.skip(!databaseUrl, 'Requires a dedicated migrated PostgreSQL database.');
  await withReservation(async (database, { restaurant, reservation, main, sibling }) => {
    const reserveSeat = (tableId: string, reservationCode: string, agent: string) => request.post('/api/table/scan', {
      data: { table_id: tableId, reservation_code: reservationCode, name: 'Ana' },
      headers: { 'user-agent': agent },
    });
    const rejected = await Promise.all(Array.from({ length: 7 }, (_, i) =>
      reserveSeat(i % 2 === 0 ? main : sibling, '000000', 'test-browser-' + i),
    ));
    expect(rejected.map(response => response.status()).sort()).toEqual([403, 403, 403, 403, 403, 429, 429]);
    const limited = await reserveSeat(sibling, '148037', 'different-browser');
    expect(limited.status()).toBe(429);
    expect(limited.headers()['retry-after']).toBe('600');
    expect(limited.headers()['set-cookie']).toBeUndefined();
    const { rows } = await database.query(`SELECT status, arrived_at,
      (SELECT count(*)::int FROM sessions WHERE restaurant_id = $2) AS sessions
      FROM table_reservations WHERE id = $1`, [reservation, restaurant]);
    expect(rows).toEqual([{ status: 'confirmed', arrived_at: null, sessions: 0 }]);
  });
});

test('the walk-in protection begins even if a scan acquired its table lock after the margin started', async ({ request }) => {
  test.skip(!databaseUrl, 'Requires a dedicated migrated PostgreSQL database.');
  await withReservation(async (database, { reservation, main }) => {
    await database.query("UPDATE table_reservations SET starts_at = now() + interval '25 minutes 4 seconds' WHERE id = $1", [reservation]);
    const { rows: [window] } = await database.query('SELECT starts_at - interval \'25 minutes\' AS starts FROM table_reservations WHERE id = $1', [reservation]);
    await database.query('BEGIN');
    let pending: ReturnType<typeof request.post> | undefined;
    try {
      await database.query('SELECT id FROM tables WHERE id = $1 FOR UPDATE', [main]);
      pending = request.post('/api/table/scan', { data: { table_id: main, name: 'Luis' } });
      await expect.poll(async () => {
        await database.query('SELECT pg_stat_clear_snapshot()');
        const { rowCount } = await database.query(`
          SELECT 1 FROM pg_stat_activity WHERE pg_backend_pid() = ANY(pg_blocking_pids(pid)) LIMIT 1`);
        return rowCount;
      }).toBe(1);
      const { rows: [before] } = await database.query('SELECT clock_timestamp() < $1::timestamptz AS before', [window.starts]);
      expect(before.before).toBe(true);
      await database.query('SELECT pg_sleep_until($1::timestamptz)', [window.starts]);
      await database.query('COMMIT');

      const response = await pending;
      expect(response.status()).toBe(409);
      expect(await response.json()).toMatchObject({ code: 'RESERVATION_ACTIVE' });
      expect(response.headers()['set-cookie']).toBeUndefined();
    } finally {
      await database.query('ROLLBACK');
      await pending;
    }
  });
});

test('an already-arrived group still waiting after its scheduled end can enter from the QR', async ({ request }) => {
  test.skip(!databaseUrl, 'Requires a dedicated migrated PostgreSQL database.');
  await withReservation(async (database, { reservation, main }) => {
    const { rows: [original] } = await database.query(`
      UPDATE table_reservations SET starts_at = now() - interval '45 minutes', ends_at = now() - interval '10 minutes',
        status = 'arrived', arrived_at = now() - interval '44 minutes', waiting_since = now() - interval '40 minutes'
      WHERE id = $1 RETURNING arrived_at`, [reservation]);
    const entry = await request.post('/api/table/scan', {
      data: { table_id: main, reservation_code: '148037', name: 'Ana' },
    });
    expect(entry.ok(), await entry.text()).toBe(true);
    expect((await request.get('/api/table/session?table_id=' + main)).status()).toBe(200);
    const { rows } = await database.query('SELECT arrived_at, waiting_since FROM table_reservations WHERE id = $1', [reservation]);
    expect(rows).toEqual([{ arrived_at: original.arrived_at, waiting_since: null }]);
  });
});

test('a short reservation past its end can register timely arrival without opening a visit', async ({ request }) => {
  test.skip(!databaseUrl, 'Requires a dedicated migrated PostgreSQL database.');
  await withReservation(async (database, { reservation, main }) => {
    await database.query(`
      UPDATE table_reservations SET starts_at = now() - interval '15 minutes', ends_at = now() - interval '5 minutes'
      WHERE id = $1`, [reservation]);
    const enter = () => request.post('/api/table/scan', {
      data: { table_id: main, reservation_code: '148037', name: 'Ana' },
    });
    const arrival = await enter();
    expect(await arrival.json()).toEqual({ success: true, data: { reservation_id: reservation, arrived: true } });
    expect(arrival.headers()['set-cookie']).toBeUndefined();
    const stale = await enter();
    expect(stale.status()).toBe(403);
    expect(stale.headers()['set-cookie']).toBeUndefined();
    expect((await request.get('/api/table/session?table_id=' + main)).status()).toBe(401);
  });
});

test('QR seating yields to another reservation whose protection begins while seating is blocked', async ({ request }) => {
  test.skip(!databaseUrl, 'Requires a dedicated migrated PostgreSQL database.');
  await withReservation(async (database, { restaurant, reservation, main }) => {
    await database.query("UPDATE table_reservations SET starts_at = now() WHERE id = $1", [reservation]);
    const { rows: [conflict] } = await database.query(`
      INSERT INTO table_reservations (restaurant_id, customer_name, party_size, starts_at, ends_at, status)
      VALUES ($1, 'Luis', 2, now() + interval '25 minutes 4 seconds', now() + interval '115 minutes', 'confirmed')
      RETURNING id, starts_at - interval '25 minutes' AS protects_at`, [restaurant]);
    await database.query('INSERT INTO reservation_tables (reservation_id, table_id) VALUES ($1, $2)', [conflict.id, main]);
    await database.query('BEGIN');
    let pending: ReturnType<typeof request.post> | undefined;
    try {
      await database.query('SELECT id FROM tables WHERE id = $1 FOR UPDATE', [main]);
      pending = request.post('/api/table/scan', {
        data: { table_id: main, reservation_code: '148037', name: 'Ana' },
      });
      await expect.poll(async () => {
        await database.query('SELECT pg_stat_clear_snapshot()');
        const { rowCount } = await database.query(`
          SELECT 1 FROM pg_stat_activity WHERE pg_backend_pid() = ANY(pg_blocking_pids(pid)) LIMIT 1`);
        return rowCount;
      }).toBe(1);
      const { rows: [clock] } = await database.query('SELECT clock_timestamp() < $1::timestamptz AS before', [conflict.protects_at]);
      expect(clock.before).toBe(true);
      await database.query('SELECT pg_sleep_until($1::timestamptz)', [conflict.protects_at]);
      await database.query('COMMIT');

      const arrival = await pending;
      expect(await arrival.json()).toEqual({ success: true, data: { reservation_id: reservation, arrived: true } });
      expect(arrival.headers()['set-cookie']).toBeUndefined();
    } finally {
      await database.query('ROLLBACK');
      await pending;
    }
  });
});
