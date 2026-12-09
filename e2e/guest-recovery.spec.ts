import { devices, expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { Client } from 'pg';

const databaseUrl = process.env.RESERVATION_TEST_DATABASE_URL;

test('a diner recovers their own orders on a second mobile device and loses access on the first', async ({ browser, baseURL }) => {
  test.skip(!databaseUrl, 'Requires a dedicated migrated PostgreSQL database.');
  const databaseTarget = new URL(databaseUrl!);
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(databaseTarget.hostname) || !databaseTarget.pathname.startsWith('/teburu_')) {
    throw new Error('Use a disposable local Teburu database.');
  }
  const database = new Client({ connectionString: databaseUrl });
  await database.connect();
  const restaurant = randomUUID(), table = randomUUID(), item = randomUUID();
  const previousDevice = await browser.newContext({ ...devices['iPhone 13'], baseURL });
  const replacementDevice = await browser.newContext({ ...devices['iPhone 13'], baseURL });

  try {
    await database.query("INSERT INTO restaurants (id, name, slug) VALUES ($1, 'Casa Teburu', $1::uuid::text)", [restaurant]);
    await database.query("INSERT INTO restaurant_settings (restaurant_id, name) VALUES ($1, 'Casa Teburu')", [restaurant]);
    await database.query('INSERT INTO tables (id, restaurant_id, table_number) VALUES ($1, $2, 1)', [table, restaurant]);
    const { rows: [category] } = await database.query(
      "INSERT INTO menu_categories (restaurant_id, name) VALUES ($1, 'Carta') RETURNING id", [restaurant]);
    await database.query(
      "INSERT INTO menu_items (id, restaurant_id, category_id, name, price) VALUES ($1,$2,$3,'Arroz',10)", [item, restaurant, category.id]);

    const first = await previousDevice.newPage();
    await first.goto('/t/' + table);
    await first.getByRole('button', { name: 'Abrir mesa' }).click();
    await first.getByLabel('Tu nombre').fill('Ana');
    await first.getByRole('button', { name: 'Entrar al menú' }).click();
    await expect(first).toHaveURL('/t/' + table + '/menu');
    const current = await previousDevice.request.get('/api/table/session?table_id=' + table);
    expect(current.ok()).toBe(true);
    const { session_id } = await current.json();
    const pinResponse = await previousDevice.request.get('/api/table/session-pin', { params: { table_id: table, session_id } });
    const { pin } = await pinResponse.json();
    const namesake = await replacementDevice.request.post('/api/table/join', { data: { table_id: table, code: pin, name: 'Ana' } });
    expect(namesake.ok(), await namesake.text()).toBe(true);
    for (const [device, qty] of [[previousDevice, 1], [replacementDevice, 2]] as const) {
      const order = await device.request.post('/api/order/create', {
        data: { session_id, operation_id: randomUUID(), items: [{ menu_item_id: item, qty }] },
      });
      expect(order.ok(), await order.text()).toBe(true);
    }
    await replacementDevice.clearCookies();

    await first.getByRole('button', { name: 'Cuenta', exact: true }).click();
    await first.getByRole('button', { name: 'Ver datos de recuperación' }).click();
    const profile = first.getByRole('region', { name: 'Mi perfil' });
    const identifier = profile.getByText(/^[A-F0-9]{12}$/);
    const personalCode = profile.getByText(/^\d{4}$/);
    await expect(identifier).toBeVisible();
    await expect(personalCode).toBeVisible();

    const second = await replacementDevice.newPage();
    await second.goto('/t/' + table);
    await second.getByRole('button', { name: 'Recuperar mi acceso' }).click();
    await second.getByLabel('Identificador personal').fill(await identifier.innerText());
    await second.getByLabel('Código personal').fill(await personalCode.innerText());
    // Let PostgreSQL commit the first attempt while the browser misses the response and its cookie.
    await second.route('**/api/table/recovery', async (route) => {
      const submitted = route.request();
      const committed = await fetch(submitted.url(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: submitted.postData(),
      });
      await committed.body?.cancel();
      await route.abort();
      expect(committed.status).toBe(200);
    }, { times: 1 });
    const recover = second.getByRole('button', { name: 'Recuperar acceso', exact: true });
    await recover.click();
    await expect(second.getByRole('alert')).toBeVisible();
    expect((await replacementDevice.request.get('/api/table/session?table_id=' + table)).status()).toBe(401);
    await recover.click();
    await expect(second).toHaveURL('/t/' + table + '/menu');
    await second.getByRole('button', { name: 'Cuenta', exact: true }).click();
    await expect(second.getByText('1x Arroz', { exact: true })).toBeVisible();
    await expect(second.getByText('2x Arroz', { exact: true })).toHaveCount(0);
    await expect(first.getByText('Esta visita ya no está activa en esta pantalla.')).toBeVisible({ timeout: 12_000 });
    await expect(personalCode).toHaveCount(0);
  } finally {
    try {
      await previousDevice.close();
      await replacementDevice.close();
      await database.query('DELETE FROM orders WHERE restaurant_id = $1', [restaurant]);
      await database.query('DELETE FROM sessions WHERE restaurant_id = $1', [restaurant]);
      await database.query('DELETE FROM restaurants WHERE id = $1', [restaurant]);
    } finally {
      await database.end();
    }
  }
});
