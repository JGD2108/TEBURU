import { devices, expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { Client } from 'pg';

const databaseUrl = process.env.RESERVATION_TEST_DATABASE_URL;

async function withTables(run: (database: Client, restaurant: string, tables: string[]) => Promise<void>) {
  const database = new Client({ connectionString: databaseUrl });
  await database.connect();
  const restaurant = randomUUID();
  const tables = Array.from({ length: 3 }, () => randomUUID());
  try {
    await database.query("INSERT INTO restaurants (id, name, slug) VALUES ($1,'Casa Teburu',$1::uuid::text)", [restaurant]);
    await database.query("INSERT INTO restaurant_settings (restaurant_id, name) VALUES ($1,'Casa Teburu')", [restaurant]);
    await database.query(
      'INSERT INTO tables (id, restaurant_id, table_number) SELECT id, $1, number FROM unnest($2::uuid[]) WITH ORDINALITY AS fixture(id, number)',
      [restaurant, tables],
    );
    await run(database, restaurant, tables);
  } finally {
    try {
      await database.query('DELETE FROM sessions WHERE restaurant_id = $1', [restaurant]);
      await database.query('DELETE FROM restaurants WHERE id = $1', [restaurant]);
    } finally {
      await database.end();
    }
  }
}

test('the QR admits one first guest when two names are confirmed together', async ({ playwright, baseURL }) => {
  test.skip(!databaseUrl, 'Requires a dedicated migrated PostgreSQL database.');
  await withTables(async (database, restaurant, [table]) => {
    const diners = await Promise.all(['Ana', 'Luis'].map(() => playwright.request.newContext({ baseURL })));
    try {
      const requests = ['Ana', 'Luis'].map((name, index) =>
        diners[index].post('/api/table/scan', { data: { table_id: table, name } }),
      );
      const responses = await Promise.all(requests);
      expect(responses.map((response) => response.status()).sort()).toEqual([200, 409]);
      const winner = responses.findIndex((response) => response.ok());
      const loser = 1 - winner;
      expect(await responses[loser].json()).toMatchObject({ code: 'SESSION_ACTIVE' });

      const sessionPath = '/api/table/session?table_id=' + table;
      const restored = await diners[winner].get(sessionPath);
      expect(await restored.json()).toMatchObject({ name: ['Ana', 'Luis'][winner] });
      expect((await diners[loser].get(sessionPath)).status()).toBe(401);

      const { rows } = await database.query(`
        SELECT
          (SELECT count(*)::int FROM sessions WHERE restaurant_id = $1) AS sessions,
          (SELECT count(*)::int FROM session_users WHERE restaurant_id = $1) AS profiles,
          (SELECT count(*)::int FROM guest_access_tokens t JOIN sessions s ON s.id = t.session_id WHERE s.restaurant_id = $1) AS accesses`,
      [restaurant]);
      expect(rows).toEqual([{ sessions: 1, profiles: 1, accesses: 1 }]);
    } finally {
      await Promise.all(diners.map((diner) => diner.dispose()));
    }
  });
});

test('mobile diners open the QR, share the PIN, and resume across their table group', async ({ browser, baseURL }) => {
  test.skip(!databaseUrl, 'Requires a dedicated migrated PostgreSQL database.');
  await withTables(async (database, restaurant, [table, sibling, otherTable]) => {
    const host = await browser.newContext({ ...devices['Pixel 7'], baseURL });
    const companion = await browser.newContext({ ...devices['Pixel 7'], baseURL });
    try {
      const first = await host.newPage();
      const second = await companion.newPage();
      const scanPath = '/api/table/scan?table_id=' + table;
      const sessionPath = '/api/table/session?table_id=' + table;

      await first.goto('/t/' + table);
      await expect(first.getByRole('button', { name: 'Abrir mesa' })).toBeVisible();
      await first.getByRole('button', { name: 'Abrir mesa' }).click();
      await first.getByLabel('Tu nombre').fill('Ana');
      await first.reload();
      expect(await (await first.request.get(scanPath)).json()).toEqual({ success: true, data: { state: 'available' } });
      await first.getByRole('button', { name: 'Abrir mesa' }).click();
      await first.getByLabel('Tu nombre').fill('Ana');
      await first.getByRole('button', { name: 'Entrar al menú' }).click();
      await expect(first.getByText('Hola, Ana', { exact: false })).toBeVisible();
      const { session_id: sessionId } = await (await first.request.get(sessionPath)).json();

      const pinPath = `/api/table/session-pin?table_id=${table}&session_id=${sessionId}`;
      expect((await second.request.get(pinPath)).status()).toBe(401);
      expect((await first.request.get(`/api/table/session-pin?table_id=${otherTable}&session_id=${sessionId}`)).status()).toBe(401);
      expect(await (await second.request.get(scanPath)).json()).toEqual({ success: true, data: { state: 'active' } });

      await first.getByRole('button', { name: 'Mesa', exact: true }).click();
      await first.getByRole('button', { name: 'Ver PIN de sesión' }).click();
      const pinStatus = first.getByRole('status').filter({ hasText: 'PIN de sesión' });
      await expect(pinStatus).toBeVisible();
      const pin = (await pinStatus.textContent())?.match(/\b\d{6}\b/)?.[0];
      expect(pin).toBeDefined();

      await second.goto('/t/' + table);
      await second.getByRole('button', { name: 'Unirme' }).click();
      await second.getByLabel('PIN de sesión').fill(pin!);
      await second.getByLabel('Tu nombre').fill('Luis');
      await second.getByRole('button', { name: 'Entrar al menú' }).click();
      await expect(second.getByText('Hola, Luis', { exact: false })).toBeVisible();
      expect(await (await second.request.get(pinPath)).json()).toEqual({ pin });

      // Reproduce the staff operation that adds a table to the same session.
      await database.query('INSERT INTO session_tables (session_id, table_id, is_primary) VALUES ($1,$2,false)', [sessionId, sibling]);
      await database.query("UPDATE tables SET status = 'occupied', current_session_id = $1 WHERE id = $2", [sessionId, sibling]);
      await second.goto('/t/' + sibling);
      await expect(second).toHaveURL('/t/' + sibling + '/menu');
      await expect(second.getByText('Hola, Luis', { exact: false })).toBeVisible();
      await second.goto('/t/' + otherTable);
      await expect(second.getByRole('button', { name: 'Abrir mesa' })).toBeVisible();
      await second.goto('/t/' + table);
      await expect(second.getByText('Hola, Luis', { exact: false })).toBeVisible();

      await database.query('UPDATE guest_access_tokens SET revoked_at = now() WHERE session_user_id IN (SELECT id FROM session_users WHERE restaurant_id = $1 AND name = $2)', [restaurant, 'Luis']);
      await second.goto('/t/' + sibling);
      await expect(second.getByRole('button', { name: 'Unirme' })).toBeVisible();
      await database.query("UPDATE sessions SET status = 'closed' WHERE id = $1", [sessionId]);
      expect((await first.request.get(sessionPath)).status()).toBe(401);
    } finally {
      await Promise.all([host.close(), companion.close()]);
    }
  });
});

test('failed PIN attempts block a correct PIN before validation on every table in the visit', async ({ request, playwright, baseURL }) => {
  test.skip(!databaseUrl, 'Requires a dedicated migrated PostgreSQL database.');
  await withTables(async (database, _restaurant, [table, sibling]) => {
    const opening = await request.post('/api/table/scan', { data: { table_id: table, name: 'Ana' } });
    expect(opening.ok()).toBe(true);
    const { session_id: sessionId } = await (await request.get('/api/table/session?table_id=' + table)).json();
    const { pin } = await (await request.get(`/api/table/session-pin?table_id=${table}&session_id=${sessionId}`)).json();
    expect(pin).toMatch(/^\d{6}$/);
    await database.query('INSERT INTO session_tables (session_id, table_id, is_primary) VALUES ($1,$2,false)', [sessionId, sibling]);
    await database.query("UPDATE tables SET status = 'occupied', current_session_id = $1 WHERE id = $2", [sessionId, sibling]);

    const limited = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { 'x-forwarded-for': '192.0.2.10' } });
    const otherOrigin = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { 'x-forwarded-for': '192.0.2.11' } });
    try {
      const wrongPin = pin === '000000' ? '000001' : '000000';
      for (let attempt = 0; attempt < 5; attempt++) {
        const wrong = await limited.post('/api/table/join', { data: { table_id: table, code: wrongPin, name: 'Luis' } });
        expect(wrong.status()).toBe(403);
      }
      const denied = await limited.post('/api/table/join', { data: { table_id: sibling, code: pin, name: 'Luis' } });
      expect(denied.status()).toBe(429);
      expect((await limited.get('/api/table/session?table_id=' + sibling)).status()).toBe(401);
      const accepted = await otherOrigin.post('/api/table/join', { data: { table_id: sibling, code: pin, name: 'Luis' } });
      expect(accepted.status()).toBe(200);
    } finally {
      await Promise.all([limited.dispose(), otherOrigin.dispose()]);
    }
  });
});
