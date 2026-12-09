import { createHash, randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const databaseUrl = process.env.RECOVERY_TEST_DATABASE_URL;
const baseUrl = process.env.RECOVERY_TEST_BASE_URL;

async function api(path: string, body?: object, cookie?: string, origin?: string) {
  const headers = new Headers({ 'Content-Type': 'application/json' });
  if (cookie) headers.set('Cookie', cookie);
  if (origin) headers.set('X-Forwarded-For', origin);
  return fetch(new URL(path, baseUrl), {
    method: body ? 'POST' : 'GET', headers, body: body ? JSON.stringify(body) : undefined,
  });
}

async function json(response: Response, status = 200) {
  const body = await response.json();
  expect(response.status, JSON.stringify(body)).toBe(status);
  return body;
}

function cookie(response: Response) {
  expect(response.headers.get('set-cookie')).toContain('HttpOnly');
  return response.headers.get('set-cookie')!.split(';')[0];
}

describe.skipIf(!databaseUrl || !baseUrl)('recovering a diner over HTTP with PostgreSQL', () => {
  let pool: Pool;
  const restaurantId = randomUUID();
  const otherRestaurantId = randomUUID();
  const tableId = randomUUID();
  const itemId = randomUUID();

  beforeAll(async () => {
    const url = new URL(databaseUrl!);
    const loopback = ['localhost', '127.0.0.1', '[::1]'];
    if (!loopback.includes(url.hostname) || !url.pathname.startsWith('/teburu_') ||
      !loopback.includes(new URL(baseUrl!).hostname)) {
      throw new Error('Use a disposable local Teburu database and web server.');
    }
    pool = new Pool({ connectionString: databaseUrl });
    await pool.query("INSERT INTO restaurants (id, name, slug) VALUES ($1, 'Recuperación', $1::uuid::text)", [restaurantId]);
    await pool.query("INSERT INTO restaurant_settings (restaurant_id, name) VALUES ($1, 'Recuperación')", [restaurantId]);
    await pool.query('INSERT INTO tables (id, restaurant_id, table_number) VALUES ($1, $2, 1)', [tableId, restaurantId]);
    const { rows: [category] } = await pool.query(
      "INSERT INTO menu_categories (restaurant_id, name) VALUES ($1, 'Carta') RETURNING id", [restaurantId],
    );
    await pool.query("INSERT INTO menu_items (id, restaurant_id, category_id, name, price) VALUES ($1, $2, $3, 'Arroz', 10)",
      [itemId, restaurantId, category.id]);
  });

  afterAll(async () => {
    if (!pool) return;
    try {
      await pool.query('DELETE FROM orders WHERE restaurant_id = ANY($1::uuid[])', [[restaurantId, otherRestaurantId]]);
      await pool.query('DELETE FROM sessions WHERE restaurant_id = ANY($1::uuid[])', [[restaurantId, otherRestaurantId]]);
      await pool.query('DELETE FROM restaurants WHERE id = ANY($1::uuid[])', [[restaurantId, otherRestaurantId]]);
    } finally {
      await pool.end();
    }
  });

  it('recovers the same profile and orders for one of two namesakes, with one concurrent winner', async () => {
    const original = await api('/api/table/scan', { table_id: tableId, name: 'Ana' });
    await json(original);
    const originalCookie = cookie(original);
    const profile = await json(await api('/api/table/session?table_id=' + tableId, undefined, originalCookie));
    const visitQuery = new URLSearchParams({ session_id: profile.session_id, table_id: tableId });
    const { pin } = await json(await api('/api/table/session-pin?' + visitQuery, undefined, originalCookie));
    const joined = await api('/api/table/join', { table_id: tableId, name: 'Ana', code: pin });
    await json(joined);
    const namesakeCookie = cookie(joined);
    await pool.query(`
      UPDATE guest_recovery_credentials credential SET code = '0007'
      FROM guest_access_tokens access
      WHERE access.session_user_id = credential.session_user_id
        AND access.token_hash = $1`, [createHash('sha256').update(originalCookie.split('=')[1]).digest('hex')]);

    const ownData = (access: string) => api('/api/table/recovery?' + visitQuery, undefined, access);
    const { recovery_id, code } = await ownData(originalCookie).then((response) => json(response));
    expect(recovery_id).toMatch(/^[A-F0-9]{12}$/);
    expect(code).toBe('0007');
    const other = await ownData(namesakeCookie).then((response) => json(response));
    expect(other.recovery_id).not.toEqual(recovery_id);
    expect(await api('/api/table/recovery?table_id=' + tableId).then((response) => response.status)).toBe(401);
    expect(profile).toEqual({ table_id: tableId, session_id: profile.session_id, name: 'Ana' });

    const placeOrder = (access: string, qty: number) => api('/api/order/create', {
      session_id: profile.session_id, operation_id: randomUUID(), items: [{ menu_item_id: itemId, qty }],
    }, access);
    await placeOrder(originalCookie, 1).then((response) => json(response));
    await placeOrder(namesakeCookie, 2).then((response) => json(response));
    const recover = (attemptId = randomUUID()) => api('/api/table/recovery', { table_id: tableId, recovery_id, code, attempt_id: attemptId });
    const attempts = await Promise.all([recover(), recover()]);
    expect(attempts.map((response) => response.status).sort()).toEqual([200, 403]);
    const recoveredCookie = cookie(attempts.find((response) => response.ok)!);

    const updated = await ownData(recoveredCookie).then((response) => json(response));
    expect(updated.recovery_id).toBe(recovery_id);
    expect(updated.code).toMatch(/^\d{4}$/);
    expect(updated.code).not.toBe(code);
    expect(await ownData(originalCookie).then((response) => response.status)).toBe(401);
    expect(await placeOrder(originalCookie, 1).then((response) => response.status)).toBe(401);
    const orders = (access: string) => api('/api/table/orders?session_id=' + profile.session_id, undefined, access);
    expect(await orders(originalCookie).then((response) => response.status)).toBe(401);
    const recoveredOrders = await orders(recoveredCookie).then((response) => json(response));
    expect(recoveredOrders.data).toEqual(expect.arrayContaining([
      expect.objectContaining({ qty: 1, is_own: true }),
      expect.objectContaining({ qty: 2, is_own: false }),
    ]));
    const namesakeOrders = await orders(namesakeCookie).then((response) => json(response));
    expect(namesakeOrders.data.filter((item: { is_own: boolean }) => item.is_own)).toEqual([
      expect.objectContaining({ qty: 2 }),
    ]);
  }, 30_000);

  it('reissues the same access after a lost response and rejects older attempts after replacement', async () => {
    const retryTable = randomUUID();
    await pool.query('INSERT INTO tables (id, restaurant_id, table_number) VALUES ($1, $2, 5)', [retryTable, restaurantId]);
    const original = await api('/api/table/scan', { table_id: retryTable, name: 'Luz' });
    await json(original);
    const originalCookie = cookie(original);
    const profile = (access: string) => api('/api/table/recovery?table_id=' + retryTable, undefined, access);
    const credentials = await json(await profile(originalCookie));
    const attempt = { table_id: retryTable, ...credentials, attempt_id: randomUUID() };
    const recover = (body: object) => api('/api/table/recovery', body);

    const lost = await recover(attempt);
    expect(lost.status).toBe(200);
    await lost.body?.cancel();
    expect((await profile(originalCookie)).status).toBe(401);

    const retried = await recover(attempt);
    expect(await json(retried)).toEqual({ table_id: retryTable });
    const recoveredCookie = cookie(retried);
    expect(cookie(await recover(attempt))).toBe(recoveredCookie);
    expect((await recover({ ...attempt, attempt_id: randomUUID() })).status).toBe(403);

    const updated = await json(await profile(recoveredCookie));
    expect(updated.recovery_id).toBe(credentials.recovery_id);
    expect(updated.code).not.toBe(credentials.code);
    const replacement = await recover({ table_id: retryTable, ...updated, attempt_id: randomUUID() });
    await json(replacement);
    const stale = await recover(attempt);
    expect(stale.status).toBe(403);
    expect(stale.headers.has('set-cookie')).toBe(false);
    expect((await profile(recoveredCookie)).status).toBe(401);
    expect((await profile(cookie(replacement))).status).toBe(200);
  }, 30_000);

  it('preserves the original access and code when inserting the replacement fails', async () => {
    const rollbackTable = randomUUID();
    await pool.query('INSERT INTO tables (id, restaurant_id, table_number) VALUES ($1, $2, 6)', [rollbackTable, restaurantId]);
    const original = await api('/api/table/scan', { table_id: rollbackTable, name: 'Sol' });
    await json(original);
    const originalCookie = cookie(original);
    const { session_id } = await json(await api('/api/table/session?table_id=' + rollbackTable, undefined, originalCookie));
    const endpoint = '/api/table/recovery?table_id=' + rollbackTable;
    const credentials = await json(await api(endpoint, undefined, originalCookie));
    const attempt = { table_id: rollbackTable, ...credentials, attempt_id: randomUUID() };

    expect(session_id).toMatch(/^[a-f0-9-]{36}$/);
    await pool.query(`CREATE FUNCTION test_fail_replacement_access() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF NEW.session_id = TG_ARGV[0]::uuid THEN
        RAISE EXCEPTION 'intentional test replacement write failure';
      END IF;
      RETURN NEW;
    END;
    $$`);
    try {
      await pool.query(`CREATE TRIGGER test_fail_replacement_access BEFORE INSERT ON guest_access_tokens
        FOR EACH ROW EXECUTE FUNCTION test_fail_replacement_access('${session_id}')`);
      const failed = await api('/api/table/recovery', attempt);
      expect(failed.status).toBe(500);
      expect(failed.headers.has('set-cookie')).toBe(false);
    } finally {
      await pool.query('DROP FUNCTION test_fail_replacement_access() CASCADE');
    }

    expect(await json(await api(endpoint, undefined, originalCookie))).toEqual(credentials);
    const recovered = await api('/api/table/recovery', attempt);
    await json(recovered);
    expect(await json(await api(endpoint, undefined, cookie(recovered)))).toEqual({
      recovery_id: credentials.recovery_id, code: expect.stringMatching(/^\d{4}$/),
    });
    expect((await api(endpoint, undefined, originalCookie)).status).toBe(401);
  }, 30_000);

  it('keeps the QR table available when the first access cannot be written', async () => {
    const rollbackTable = randomUUID();
    const guestName = 'Visitante ' + randomUUID();
    await pool.query('INSERT INTO tables (id, restaurant_id, table_number) VALUES ($1, $2, 7)', [rollbackTable, restaurantId]);
    await pool.query(`CREATE FUNCTION test_fail_first_access() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF EXISTS (SELECT 1 FROM session_users WHERE id = NEW.session_user_id AND name = TG_ARGV[0]) THEN
        RAISE EXCEPTION 'intentional test write failure';
      END IF;
      RETURN NEW;
    END;
    $$`);
    try {
      await pool.query(`CREATE TRIGGER test_fail_first_access BEFORE INSERT ON guest_access_tokens
        FOR EACH ROW EXECUTE FUNCTION test_fail_first_access('${guestName}')`);
      const failed = await api('/api/table/scan', { table_id: rollbackTable, name: guestName });
      expect(failed.status).toBe(500);
      expect(failed.headers.has('set-cookie')).toBe(false);
    } finally {
      await pool.query('DROP FUNCTION test_fail_first_access() CASCADE');
    }

    expect(await json(await api('/api/table/scan?table_id=' + rollbackTable))).toEqual({
      success: true, data: { state: 'available' },
    });
    const { rows: [state] } = await pool.query(`
      SELECT (SELECT count(*)::int FROM sessions WHERE table_id = $1) AS visits,
        (SELECT count(*)::int FROM session_users WHERE restaurant_id = $2 AND name = $3) AS profiles`,
    [rollbackTable, restaurantId, guestName]);
    expect(state).toEqual({ visits: 0, profiles: 0 });
    const opened = await api('/api/table/scan', { table_id: rollbackTable, name: guestName });
    await json(opened);
    expect((await api('/api/table/session?table_id=' + rollbackTable, undefined, cookie(opened))).status).toBe(200);
  }, 30_000);

  it('rejects credentials from other visits and limits all origins across the table group before verification', async () => {
    const primary = randomUUID(), linked = randomUUID(), different = randomUUID(), differentRestaurantTable = randomUUID();
    await pool.query("INSERT INTO restaurants (id, name, slug) VALUES ($1, 'Otro local', $1::uuid::text)", [otherRestaurantId]);
    await pool.query("INSERT INTO restaurant_settings (restaurant_id, name) VALUES ($1, 'Otro local')", [otherRestaurantId]);
    await pool.query(`
      INSERT INTO tables (id, restaurant_id, table_number) VALUES ($1, $5, 2), ($2, $5, 3), ($3, $5, 4), ($4, $6, 1)`,
    [primary, linked, different, differentRestaurantTable, restaurantId, otherRestaurantId]);
    await json(await api('/api/table/scan', { table_id: different, name: 'Bea' }));
    await json(await api('/api/table/scan', { table_id: differentRestaurantTable, name: 'Caro' }));
    const access = await api('/api/table/scan', { table_id: primary, name: 'Ana' });
    await json(access);
    const myCookie = cookie(access);
    const { session_id } = await json(await api('/api/table/session?table_id=' + primary, undefined, myCookie));
    await pool.query('INSERT INTO session_tables (session_id, table_id, is_primary) VALUES ($1, $2, false)', [session_id, linked]);
    await pool.query("UPDATE tables SET current_session_id = $1, status = 'occupied' WHERE id = $2", [session_id, linked]);
    const credentials = await json(await api('/api/table/recovery?table_id=' + primary, undefined, myCookie));
    const recover = (table: string, pair = credentials, origin = '203.0.113.10') =>
      api('/api/table/recovery', { table_id: table, ...pair, attempt_id: randomUUID() }, undefined, origin);
    const denied = await recover(different).then((response) => json(response, 403));
    expect(await recover(differentRestaurantTable).then((response) => json(response, 403))).toEqual(denied);
    const wrong = { ...credentials, code: credentials.code === '0000' ? '0001' : '0000' };
    const unknown = { ...wrong, recovery_id: '000000000000' };
    for (let attempt = 0; attempt < 5; attempt++) {
      expect(await recover(primary, attempt === 0 ? unknown : wrong).then((response) => json(response, 403))).toEqual(denied);
    }
    expect((await recover(linked)).status).toBe(429);
    for (let origin = 11; origin <= 13; origin++) {
      for (let attempt = 0; attempt < 5; attempt++) {
        expect((await recover(linked, wrong, '203.0.113.' + origin)).status).toBe(403);
      }
    }
    const throttled = await recover(primary, credentials, '203.0.113.14');
    expect(throttled.status).toBe(429);
    expect(throttled.headers.get('retry-after')).toBe('600');
    expect(throttled.headers.has('set-cookie')).toBe(false);
    expect((await api('/api/table/recovery?table_id=' + linked, undefined, myCookie)).status).toBe(200);

    await pool.query("UPDATE sessions SET status = 'closed' WHERE id = $1", [session_id]);
    expect(await recover(primary).then((response) => json(response, 403))).toEqual(denied);
    expect((await api('/api/table/recovery?table_id=' + primary, undefined, myCookie)).status).toBe(401);
  }, 30_000);
});
