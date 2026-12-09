import { devices, expect, test, type BrowserContext } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Client } from 'pg';

const databaseUrl = process.env.RESERVATION_TEST_DATABASE_URL;
const fixturePath = process.env.TEBURU_E2E_RECOVERY_IDENTITIES;
const authUrl = process.env.TEBURU_E2E_RECOVERY_AUTH_URL;
const endpoint = '/api/table/recovery/staff';

type Identity = { id: string; email: string; password: string };

test('the assigned waiter issues a personal replacement after verbal confirmation', async ({ browser, baseURL, request }) => {
  test.skip(!databaseUrl || !fixturePath || !authUrl, 'Requires a disposable database and local staff identities.');
  const target = new URL(databaseUrl!);
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(target.hostname) || !target.pathname.startsWith('/teburu_') ||
      new URL(authUrl!).hostname !== '127.0.0.1') {
    throw new Error('Use local test database and identity fixtures.');
  }

  // Fixture identities are ordered as assigned waiter, other waiter, waiter of another restaurant, administrator.
  const [assigned, other, outsider, admin] = JSON.parse(readFileSync(fixturePath!, 'utf8')) as Identity[];
  const database = new Client({ connectionString: databaseUrl });
  const restaurant = randomUUID(), secondRestaurant = randomUUID(), table = randomUUID(), otherTable = randomUUID();
  const anotherTable = randomUUID(), item = randomUUID();
  const contexts: BrowserContext[] = [];
  await database.connect();

  async function staffHeaders(identity: Identity) {
    const login = await request.post(authUrl + '/auth/v1/token?grant_type=password', {
      headers: { apikey: 'teburu-local-auth-fixture' },
      data: { email: identity.email, password: identity.password },
    });
    expect(login.ok()).toBe(true);
    return { Authorization: 'Bearer ' + (await login.json()).access_token };
  }

  async function guestDevice() {
    const context = await browser.newContext({ ...devices['iPhone 13'], baseURL });
    contexts.push(context);
    return context;
  }

  async function openVisit(device: BrowserContext, tableId: string) {
    const opened = await device.request.post('/api/table/scan', { data: { table_id: tableId, name: 'Ana' } });
    expect(opened.ok(), await opened.text()).toBe(true);
    const session = await device.request.get('/api/table/session', { params: { table_id: tableId } });
    expect(session.ok(), await session.text()).toBe(true);
    return (await session.json()).session_id as string;
  }

  async function profile(device: BrowserContext, tableId: string) {
    const response = await device.request.get('/api/table/recovery', { params: { table_id: tableId } });
    expect(response.ok()).toBe(true);
    return await response.json() as { recovery_id: string; code: string };
  }

  try {
    for (const id of [restaurant, secondRestaurant]) {
      await database.query("INSERT INTO restaurants (id, name, slug) VALUES ($1, 'Casa Teburu', $1::uuid::text)", [id]);
      await database.query("INSERT INTO restaurant_settings (restaurant_id, name) VALUES ($1, 'Casa Teburu')", [id]);
    }
    for (const person of [assigned, other, outsider, admin]) {
      await database.query("INSERT INTO staff (restaurant_id, user_id, name, role, email) VALUES ($1, $2, 'Servicio', $3, $4)",
        [person === outsider ? secondRestaurant : restaurant, person.id, person === admin ? 'admin' : 'waiter', person.email]);
    }
    await database.query(`INSERT INTO tables (id, restaurant_id, table_number, assigned_waiter_id) VALUES
      ($1, $2, 1, $3), ($4, $2, 2, $3), ($5, $6, 1, $7)`,
      [table, restaurant, assigned.id, anotherTable, otherTable, secondRestaurant, outsider.id]);
    const { rows: [category] } = await database.query(
      "INSERT INTO menu_categories (restaurant_id, name) VALUES ($1, 'Carta') RETURNING id", [restaurant]);
    await database.query(
      "INSERT INTO menu_items (id, restaurant_id, category_id, name, price) VALUES ($1,$2,$3,'Arroz',10)", [item, restaurant, category.id]);

    const previous = await guestDevice();
    const namesake = await guestDevice();
    const replacement = await guestDevice();
    const anotherVisit = await guestDevice();
    const foreignVisit = await guestDevice();
    const sessionId = await openVisit(previous, table);
    const anotherSession = await openVisit(anotherVisit, anotherTable);
    const foreignSession = await openVisit(foreignVisit, otherTable);
    const pin = await previous.request.get('/api/table/session-pin', { params: { table_id: table, session_id: sessionId } });
    expect(pin.ok()).toBe(true);
    const joined = await namesake.request.post('/api/table/join', {
      data: { table_id: table, code: (await pin.json()).pin, name: 'Ana' },
    });
    expect(joined.ok(), await joined.text()).toBe(true);
    const firstProfile = await profile(previous, table);
    const secondProfile = await profile(namesake, table);
    const foreignProfile = await profile(foreignVisit, otherTable);
    const anotherProfile = await profile(anotherVisit, anotherTable);
    expect(firstProfile.recovery_id).not.toBe(secondProfile.recovery_id);

    const order = (device: BrowserContext, qty: number) => device.request.post('/api/order/create', {
      data: { session_id: sessionId, operation_id: randomUUID(), items: [{ menu_item_id: item, qty }] },
    });
    expect((await order(previous, 1)).ok()).toBe(true);
    expect((await order(namesake, 2)).ok()).toBe(true);

    const attempt = {
      table_id: table, session_id: sessionId, assignment_revision: '0', recovery_id: firstProfile.recovery_id,
      verbally_confirmed: true,
    };
    const assignedHeaders = await staffHeaders(assigned);
    const catalogUrl = endpoint + '?' + new URLSearchParams({
      table_id: table, session_id: sessionId, assignment_revision: attempt.assignment_revision,
    });
    expect((await request.get(catalogUrl)).status()).toBe(401);
    for (const [identity, status] of [[other, 404], [outsider, 404], [admin, 403]] as const) {
      const headers = await staffHeaders(identity);
      expect((await request.get(catalogUrl, { headers })).status()).toBe(status);
      expect((await request.post(endpoint, { headers, data: attempt })).status()).toBe(status);
    }
    expect((await request.post(endpoint, {
      headers: assignedHeaders,
      data: { ...attempt, table_id: otherTable, session_id: foreignSession, recovery_id: foreignProfile.recovery_id },
    })).status()).toBe(404);
    expect((await request.post(endpoint, {
      headers: assignedHeaders, data: { ...attempt, table_id: otherTable },
    })).status()).toBe(404);
    expect((await request.post(endpoint, {
      headers: assignedHeaders, data: { ...attempt, recovery_id: anotherProfile.recovery_id },
    })).status()).toBe(404);
    expect((await request.post(endpoint, {
      headers: assignedHeaders, data: { ...attempt, assignment_revision: '1' },
    })).status()).toBe(409);
    expect((await request.post(endpoint, {
      headers: assignedHeaders, data: { ...attempt, verbally_confirmed: false },
    })).status()).toBe(400);
    expect(await profile(previous, table)).toEqual(firstProfile);
    const previousAttempt = { table_id: table, ...firstProfile, attempt_id: randomUUID() };
    const recoveredBeforeReset = await previous.request.post('/api/table/recovery', { data: previousAttempt });
    expect(recoveredBeforeReset.ok()).toBe(true);
    const credentialsBeforeReset = await profile(previous, table);

    const staffPage = await browser.newPage({ baseURL });
    contexts.push(staffPage.context());
    await staffPage.goto('/admin/login');
    await staffPage.locator('input[type=email]').fill(assigned.email);
    await staffPage.locator('input[type=password]').fill(assigned.password);
    await staffPage.locator('form button[type=submit]').click();
    await expect(staffPage).toHaveURL('/admin');
    const tableCard = staffPage.getByRole('region', { name: 'Mesa 1', exact: true });
    const listingResponse = staffPage.waitForResponse((response) =>
      new URL(response.url()).pathname === endpoint && response.request().method() === 'GET');
    await tableCard.getByRole('button', { name: 'Restablecer código personal' }).click();
    const listing = await listingResponse;
    expect(listing.headers()['cache-control']).toBe('no-store');
    const listed = await listing.json();
    expect(listed.data).toHaveLength(2);
    expect(listed).toEqual({ data: expect.arrayContaining([
      { name: 'Ana', recovery_id: firstProfile.recovery_id }, { name: 'Ana', recovery_id: secondProfile.recovery_id },
    ]) });
    const selector = tableCard.getByLabel('Perfil del comensal');
    await expect(selector.getByRole('option', { name: 'Ana · ' + secondProfile.recovery_id })).toHaveCount(1);
    await selector.selectOption(firstProfile.recovery_id);
    const confirm = tableCard.getByRole('button', { name: 'Generar nuevo código' });
    await expect(confirm).toBeDisabled();
    await tableCard.getByLabel('El comensal confirmó verbalmente su perfil').check();
    const resetResponse = staffPage.waitForResponse((response) =>
      new URL(response.url()).pathname === endpoint && response.request().method() === 'POST');
    await confirm.click();
    const reset = await resetResponse;
    expect(reset.status(), await reset.text()).toBe(200);
    expect(reset.headers()['cache-control']).toBe('no-store');
    const { code } = await reset.json();
    expect(await reset.json()).toEqual({ code: expect.stringMatching(/^\d{4}$/) });
    expect(code).not.toBe(credentialsBeforeReset.code);
    await expect(tableCard.getByLabel('Nuevo código personal')).toHaveText(code);
    await tableCard.getByRole('button', { name: 'Cerrar recuperación' }).click();
    await expect(tableCard.getByLabel('Nuevo código personal')).toHaveCount(0);

    expect((await previous.request.get('/api/table/session', { params: { table_id: table } })).status()).toBe(401);
    expect((await order(previous, 1)).status()).toBe(401);
    expect(await profile(namesake, table)).toEqual(secondProfile);
    const invalidatedCode = await replacement.request.post('/api/table/recovery', {
      data: { table_id: table, ...credentialsBeforeReset, attempt_id: randomUUID() },
    });
    expect(invalidatedCode.status()).toBe(403);
    const revokedAttempt = await replacement.request.post('/api/table/recovery', { data: previousAttempt });
    expect(revokedAttempt.status()).toBe(403);
    expect(revokedAttempt.headers()['set-cookie']).toBeUndefined();

    const recoveryPage = await replacement.newPage();
    await recoveryPage.goto('/t/' + table);
    await recoveryPage.getByRole('button', { name: 'Recuperar mi acceso' }).click();
    await recoveryPage.getByLabel('Identificador personal').fill(firstProfile.recovery_id);
    await recoveryPage.getByLabel('Código personal').fill(code);
    await recoveryPage.getByRole('button', { name: 'Recuperar acceso', exact: true }).click();
    await expect(recoveryPage).toHaveURL('/t/' + table + '/menu');
    await recoveryPage.getByRole('button', { name: 'Cuenta', exact: true }).click();
    await expect(recoveryPage.getByText('1x Arroz', { exact: true })).toBeVisible();
    await expect(recoveryPage.getByText('2x Arroz', { exact: true })).toHaveCount(0);

    const { rows: [{ session_user_id: targetGuest }] } = await database.query(
      'SELECT session_user_id FROM guest_recovery_credentials WHERE recovery_id = $1', [firstProfile.recovery_id]);
    const { rows: audit } = await database.query(`SELECT actor_staff_id, table_ids, previous_state, next_state, metadata, reason
      FROM table_operation_events WHERE operation = 'guest_recovery_reset' AND session_id = $1 AND restaurant_id = $2`,
      [sessionId, restaurant]);
    expect(audit).toEqual([{
      actor_staff_id: assigned.id, table_ids: [table], previous_state: {}, next_state: {},
      metadata: { authenticated_actor_user_id: assigned.id, session_user_id: targetGuest }, reason: null,
    }]);

    const closed = await request.post('/api/table/checkout', { headers: assignedHeaders, data: {
      table_id: anotherTable, session_id: anotherSession, assignment_revision: '0', operation_id: randomUUID(),
    } });
    expect(closed.ok(), await closed.text()).toBe(true);
    expect((await request.get(endpoint, {
      headers: assignedHeaders,
      params: { table_id: anotherTable, session_id: anotherSession, assignment_revision: '0' },
    })).status()).toBe(404);
    expect((await request.post(endpoint, {
      headers: assignedHeaders,
      data: { ...attempt, table_id: anotherTable, session_id: anotherSession, recovery_id: anotherProfile.recovery_id },
    })).status()).toBe(404);
  } finally {
    try {
      await Promise.all(contexts.map((context) => context.close()));
      await database.query('DELETE FROM orders WHERE restaurant_id = ANY($1::uuid[])', [[restaurant, secondRestaurant]]);
      await database.query('DELETE FROM sessions WHERE restaurant_id = ANY($1::uuid[])', [[restaurant, secondRestaurant]]);
      await database.query('DELETE FROM restaurants WHERE id = ANY($1::uuid[])', [[restaurant, secondRestaurant]]);
    } finally {
      await database.end();
    }
  }
});
