import { randomUUID } from 'node:crypto';
import { expect, request as playwrightRequest, test, type APIRequestContext, type Page } from '@playwright/test';
import type { ReadyItemAlert } from '../src/lib/ready-item-alerts';

const required = [
  'E2E_ADMIN_EMAIL', 'E2E_ADMIN_PASSWORD', 'E2E_SUPABASE_URL',
  'E2E_SUPABASE_ANON_KEY', 'E2E_MENU_ITEM_ID',
] as const;
const missing = required.filter((name) => !process.env[name]);

async function staffClient(baseURL: string | undefined, email: string, password: string) {
  const auth = await playwrightRequest.newContext({ baseURL: process.env.E2E_SUPABASE_URL });
  try {
    const signIn = await auth.post('/auth/v1/token?grant_type=password', {
      headers: { apikey: process.env.E2E_SUPABASE_ANON_KEY!, Authorization: `Bearer ${process.env.E2E_SUPABASE_ANON_KEY}` },
      data: { email, password },
    });
    expect(signIn.ok()).toBeTruthy();
    const { access_token: token } = await signIn.json();
    return playwrightRequest.newContext({ baseURL, extraHTTPHeaders: { Authorization: `Bearer ${token}` } });
  } finally {
    await auth.dispose();
  }
}

async function signIntoDashboard(page: Page, credentials: { email: string; password: string }) {
  await page.goto('/admin/login');
  await page.locator('input[type=email]').fill(credentials.email);
  await page.locator('input[type=password]').fill(credentials.password);
  await page.getByRole('button', { name: 'Iniciar Sesión' }).click();
  await expect(page).toHaveURL(/\/admin$/, { timeout: 15000 });
}

test('the kitchen and current waiter share the remaining delivery balance through checkout', async ({ baseURL, page }) => {
  if (missing.length) {
    if (process.env.E2E_REQUIRE_FULL === 'true') throw new Error(`Missing full E2E configuration: ${missing.join(', ')}`);
    test.skip(true, 'Dedicated staging credentials and menu fixture are required');
  }

  const admin = await staffClient(baseURL, process.env.E2E_ADMIN_EMAIL!, process.env.E2E_ADMIN_PASSWORD!);
  const clients: APIRequestContext[] = [admin];
  const staffIds: string[] = [];
  let tableId: string | undefined;
  let sessionId: string | undefined;
  const tableNumber = 800000 + (Date.now() % 100000);

  async function createStaff(role: 'kitchen' | 'waiter') {
    const nonce = randomUUID();
    const credentials = { email: `teburu-e2e-${nonce}@example.invalid`, password: `E2e-Strong-${nonce}!` };
    const response = await admin.post('/api/staff', { data: { name: `E2E ${role}`, role, ...credentials } });
    expect(response.status()).toBe(201);
    const id = (await response.json()).data.user_id as string;
    staffIds.push(id);
    const client = await staffClient(baseURL, credentials.email, credentials.password);
    clients.push(client);
    return { id, client, credentials };
  }

  const assign = (waiterId: string) => admin.patch('/api/admin/tables', { data: { id: tableId, assigned_waiter_id: waiterId } });

  try {
    const kitchen = await createStaff('kitchen');
    const initialWaiter = await createStaff('waiter');
    const nextWaiter = await createStaff('waiter');

    const tableResponse = await admin.post('/api/admin/tables', { data: { table_number: tableNumber, capacity: 2 } });
    expect(tableResponse.status()).toBe(201);
    tableId = (await tableResponse.json()).data.id;
    expect((await assign(initialWaiter.id)).ok()).toBeTruthy();

    const pinResponse = await admin.post('/api/table/generate-pin', { data: { table_id: tableId } });
    expect(pinResponse.ok()).toBeTruthy();
    const { pin, session_id } = await pinResponse.json();
    sessionId = session_id;
    expect(sessionId).toBeTruthy();

    const guest = await playwrightRequest.newContext({ baseURL });
    clients.push(guest);
    const join = await guest.post('/api/table/join', { data: { table_id: tableId, code: pin, name: 'Invitado E2E' } });
    expect(join.ok()).toBeTruthy();
    const restoredGuest = await playwrightRequest.newContext({ baseURL, storageState: await guest.storageState() });
    clients.push(restoredGuest);
    const restored = await restoredGuest.get(`/api/table/session?table_id=${tableId}`);
    expect(restored.ok()).toBeTruthy();
    await expect(restored.json()).resolves.toMatchObject({ table_id: tableId, name: 'Invitado E2E' });

    const order = await restoredGuest.post('/api/order/create', {
      data: { session_id: sessionId, operation_id: randomUUID(), items: [
        { menu_item_id: process.env.E2E_MENU_ITEM_ID, qty: 3, notes: 'E2E primera tanda' },
        { menu_item_id: process.env.E2E_MENU_ITEM_ID, qty: 3, notes: 'E2E segunda tanda' },
      ] },
    });
    expect(order.ok()).toBeTruthy();
    const { order_id: orderId } = await order.json();
    type KitchenLine = { order_id: string; item_id: string; session_id: string; notes: string; version: number };

    const getLines = async () => {
      const response = await kitchen.client.get('/api/kds');
      expect(response.ok()).toBeTruthy();
      return ((await response.json()).data as KitchenLine[]).filter((item) => item.order_id === orderId);
    };
    const target = ({ item_id, session_id, version }: KitchenLine) => ({ item_id, session_id, version });
    const batch = (items: KitchenLine[], status: 'preparing' | 'ready') => kitchen.client.post('/api/kds/bulk', {
      data: { status, items: items.map(target), operation_id: randomUUID() },
    });

    const lines = await getLines();
    expect(lines).toHaveLength(2);
    const preparation = await batch(lines, 'preparing');
    expect(preparation.ok()).toBeTruthy();
    const preparing = await getLines();
    const first = preparing.find((item) => item.notes === 'E2E primera tanda')!;
    const second = preparing.find((item) => item.notes === 'E2E segunda tanda')!;
    const staleBatch = await batch([first, { ...second, version: 0 }], 'ready');
    expect(staleBatch.status()).toBe(409);
    expect(await getLines()).toEqual(preparing);

    const prepare = (item: KitchenLine, quantity: number) => kitchen.client.post('/api/kds/update', {
      data: { ...target(item), status: 'ready', quantity, operation_id: randomUUID() },
    });
    expect((await prepare(first, 1)).ok()).toBeTruthy();

    const getAlerts = async (client: APIRequestContext) => {
      const response = await client.get('/api/salon');
      expect(response.ok()).toBeTruthy();
      return ((await response.json()).ready_item_alerts as ReadyItemAlert[]).filter((alert) => alert.order_id === orderId);
    };
    const deliver = (client: APIRequestContext, alert: ReadyItemAlert, quantity: number, operationId = randomUUID()) => client.post('/api/orders/deliver', {
      data: {
        session_id: alert.session_id, order_id: alert.order_id, order_item_id: alert.order_item_id, quantity,
        assignment_revision: alert.assignment_revision, version: alert.version, operation_id: operationId,
      },
    });

    const [firstAlert] = await getAlerts(initialWaiter.client);
    expect(firstAlert).toMatchObject({ servable_quantity: 1, pending_quantity: 3, service_course_name: 'General' });
    expect(await getAlerts(nextWaiter.client)).toEqual([]);
    expect((await deliver(initialWaiter.client, firstAlert, 2)).status()).toBe(409);

    await signIntoDashboard(page, initialWaiter.credentials);
    const card = page.getByRole('region', { name: 'Alertas de platos listos' }).getByRole('article')
      .filter({ hasText: `Mesa ${tableNumber}` });
    await expect(card).toContainText('1 listas · 3 pendientes');
    const confirmed = page.waitForResponse((response) => response.url().endsWith('/api/orders/deliver'));
    await card.getByRole('button', { name: 'Confirmar entrega' }).click();
    expect((await confirmed).ok()).toBeTruthy();
    await expect(card).toHaveCount(0);

    expect((await prepare(second, 3)).ok()).toBeTruthy();
    const [secondAlert] = await getAlerts(initialWaiter.client);
    expect(secondAlert).toMatchObject({ order_item_id: second.item_id, servable_quantity: 3, pending_quantity: 3 });
    const operationId = randomUUID();
    const partial = await deliver(initialWaiter.client, secondAlert, 1, operationId);
    expect(partial.ok()).toBeTruthy();
    const receipt = await partial.json();
    expect(receipt).toMatchObject({ item: { served_quantity: 1, servable_quantity: 2, pending_quantity: 2 } });
    expect(await (await deliver(initialWaiter.client, secondAlert, 1, operationId)).json()).toEqual(receipt);
    expect((await deliver(initialWaiter.client, secondAlert, 1)).status()).toBe(409);

    const [previousAssignment] = await getAlerts(initialWaiter.client);
    expect((await assign(nextWaiter.id)).ok()).toBeTruthy();
    expect(await getAlerts(initialWaiter.client)).toEqual([]);
    expect((await deliver(initialWaiter.client, previousAssignment, 1)).status()).toBe(403);
    expect((await deliver(nextWaiter.client, previousAssignment, 1)).status()).toBe(409);
    const [remaining] = await getAlerts(nextWaiter.client);
    expect(remaining).toMatchObject({ waiter_id: nextWaiter.id, servable_quantity: 2, pending_quantity: 2 });

    const blocked = await nextWaiter.client.post('/api/table/checkout', {
      data: { table_id: tableId, session_id: sessionId, assignment_revision: remaining.assignment_revision, operation_id: randomUUID() },
    });
    expect(blocked.status()).toBe(409);
    expect(await blocked.json()).toMatchObject({
      code: 'PENDING_ITEMS',
      pending_items: expect.arrayContaining([
        expect.objectContaining({ order_item_id: first.item_id, pending_quantity: 2 }),
        expect.objectContaining({ order_item_id: second.item_id, pending_quantity: 2 }),
      ]),
    });

    expect((await deliver(nextWaiter.client, remaining, 1)).ok()).toBeTruthy();
    const [lastUnit] = await getAlerts(nextWaiter.client);
    expect(lastUnit).toMatchObject({ servable_quantity: 1, pending_quantity: 1 });
    const concurrent = await Promise.all([deliver(nextWaiter.client, lastUnit, 1), deliver(nextWaiter.client, lastUnit, 1)]);
    expect(concurrent.map((response) => response.status()).sort()).toEqual([200, 409]);
    expect(await getAlerts(nextWaiter.client)).toEqual([]);

    const unfinished = await getLines();
    expect(unfinished).toHaveLength(1);
    expect((await batch(unfinished, 'ready')).ok()).toBeTruthy();
    const [finalAlert] = await getAlerts(nextWaiter.client);
    expect(finalAlert).toMatchObject({ order_item_id: first.item_id, servable_quantity: 2, pending_quantity: 2 });
    expect((await deliver(nextWaiter.client, finalAlert, 2)).ok()).toBeTruthy();
    expect(await getAlerts(nextWaiter.client)).toEqual([]);
    expect((await nextWaiter.client.post('/api/table/checkout', {
      data: { table_id: tableId, session_id: sessionId, assignment_revision: finalAlert.assignment_revision, operation_id: randomUUID() },
    })).ok()).toBeTruthy();
    expect((await restoredGuest.get(`/api/table/session?table_id=${tableId}`)).status()).toBe(401);
  } finally {
    if (tableId && sessionId) {
      const checkout = await admin.post('/api/table/checkout', {
        data: { table_id: tableId, session_id: sessionId, operation_id: randomUUID() },
      });
      if (checkout.status() === 409) {
        const { closures } = await checkout.json();
        if (closures?.[0]) {
          await admin.post('/api/table/operations', { data: {
            action: 'force_close', table_id: tableId, session_id: sessionId, operation_id: randomUUID(),
            reason: 'Limpieza de la visita de prueba E2E', pending_revision: closures[0].pending_revision,
          } });
        }
      }
    } else if (tableId) {
      await admin.delete(`/api/admin/tables?id=${encodeURIComponent(tableId)}`);
    }
    for (const staffId of staffIds) await admin.delete(`/api/staff?user_id=${staffId}`);
    for (const client of clients) await client.dispose();
  }
});


test('an administrator reviews the updated group balance and retries its receipt', async ({ baseURL, page }) => {
  if (missing.length) {
    if (process.env.E2E_REQUIRE_FULL === 'true') throw new Error(`Missing full E2E configuration: ${missing.join(', ')}`);
    test.skip(true, 'Dedicated staging credentials and menu fixture are required');
  }

  const credentials = { email: process.env.E2E_ADMIN_EMAIL!, password: process.env.E2E_ADMIN_PASSWORD! };
  const admin = await staffClient(baseURL, credentials.email, credentials.password);
  const guest = await playwrightRequest.newContext({ baseURL });
  const tableNumbers = [900000 + (Date.now() % 40000) * 2];
  tableNumbers.push(tableNumbers[0] + 1);
  const tableIds: string[] = [];
  const opened: string[] = [];
  try {
    for (const tableNumber of tableNumbers) {
      const created = await admin.post('/api/admin/tables', { data: { table_number: tableNumber, capacity: 2 } });
      expect(created.status()).toBe(201);
      tableIds.push((await created.json()).data.id);
    }
    const opening = await admin.post('/api/table/activate', { data: { table_ids: tableIds } });
    expect(opening.ok()).toBeTruthy();
    const { session_id: sessionId, pin } = await opening.json();
    opened.push(sessionId);
    expect((await guest.post('/api/table/join', {
      data: { table_id: tableIds[0], name: 'Invitada de cierre', code: pin },
    })).ok()).toBeTruthy();

    const placeOrder = (qty: number) => guest.post('/api/order/create', {
      data: { session_id: sessionId, operation_id: randomUUID(), items: [{ menu_item_id: process.env.E2E_MENU_ITEM_ID, qty }] },
    });
    expect((await placeOrder(1)).ok()).toBeTruthy();
    await signIntoDashboard(page, credentials);
    await page.getByRole('button', { name: 'Operación y Reservas' }).click();
    const table = page.getByRole('article').filter({
      has: page.getByRole('checkbox', { name: `Seleccionar mesa ${tableNumbers[0]}`, exact: true }),
    });
    await table.getByRole('button', { name: 'Forzar cierre' }).click();
    const dialog = page.getByRole('dialog', { name: 'Cierre forzado' });
    await expect(dialog.getByRole('heading', { name: `Mesas ${tableNumbers.join(', ')}` })).toBeVisible();
    await expect(dialog.getByRole('listitem')).toHaveText(/× 1/);
    await dialog.getByLabel('Motivo obligatorio').fill('Cierre de la visita de prueba');
    expect((await placeOrder(2)).ok()).toBeTruthy();
    await dialog.getByRole('button', { name: 'Aprobar saldo y cerrar' }).click();
    await expect(dialog.getByRole('alert')).toContainText('Revisa y aprueba las cantidades vigentes');
    await expect(dialog.getByRole('listitem')).toHaveCount(2);
    await expect(dialog.getByRole('listitem').filter({ hasText: '× 2' })).toBeVisible();
    expect((await guest.get(`/api/table/session?table_id=${tableIds[0]}`)).ok()).toBeTruthy();

    await page.route('**/api/admin/table-operations/actions', async (route) => {
      const result = await route.fetch();
      expect(result.ok()).toBeTruthy();
      await route.abort('connectionreset');
    }, { times: 1 });
    await dialog.getByRole('button', { name: 'Aprobar saldo y cerrar' }).click();
    await expect(dialog.getByRole('alert')).toContainText('recuperar su recibo');
    const reused = await admin.post('/api/table/activate', { data: { table_ids: tableIds } });
    expect(reused.ok()).toBeTruthy();
    const { session_id: nextSessionId } = await reused.json();
    expect(nextSessionId).not.toBe(sessionId);
    opened.push(nextSessionId);

    await dialog.getByRole('button', { name: 'Reintentar cierre' }).click();
    await expect(dialog).toHaveCount(0);
    const overview = await admin.get('/api/admin/table-operations');
    expect(overview.ok()).toBeTruthy();
    const { data } = await overview.json();
    expect(data.tables.filter((item: { id: string }) => tableIds.includes(item.id))).toEqual([
      expect.objectContaining({ current_session_id: nextSessionId }),
      expect.objectContaining({ current_session_id: nextSessionId }),
    ]);
  } finally {
    for (const sessionId of opened.reverse()) {
      const checkout = await admin.post('/api/table/checkout', {
        data: { table_id: tableIds[0], session_id: sessionId, operation_id: randomUUID() },
      });
      if (checkout.status() === 409) {
        const { closures } = await checkout.json();
        if (closures?.[0]) {
          await admin.post('/api/table/operations', { data: {
            action: 'force_close', table_id: tableIds[0], session_id: sessionId, operation_id: randomUUID(),
            reason: 'Limpieza de la visita de prueba E2E', pending_revision: closures[0].pending_revision,
          } });
        }
      }
    }
    if (!opened.length) {
      for (const tableId of tableIds) await admin.delete(`/api/admin/tables?id=${encodeURIComponent(tableId)}`);
    }
    await Promise.all([admin.dispose(), guest.dispose()]);
  }
});

test('the waiter switches to course service and confirms the whole ready course', async ({ baseURL, page }) => {
  const { E2E_WAITER_EMAIL: email, E2E_WAITER_PASSWORD: password, E2E_WAITER_ID: waiterId } = process.env;
  test.skip(missing.length > 0 || !email || !password || !waiterId, 'Dedicated restaurant fixtures are required');
  const admin = await staffClient(baseURL, process.env.E2E_ADMIN_EMAIL!, process.env.E2E_ADMIN_PASSWORD!);
  const guest = await playwrightRequest.newContext({ baseURL });
  const tableNumber = 950000 + parseInt(randomUUID().slice(0, 8), 16) % 50000;
  let tableId: string | undefined;
  let sessionId: string | undefined;

  try {
    const table = await admin.post('/api/admin/tables', { data: { table_number: tableNumber, capacity: 2 } });
    expect(table.status()).toBe(201);
    tableId = (await table.json()).data.id;
    expect((await admin.patch('/api/admin/tables', { data: { id: tableId, assigned_waiter_id: waiterId } })).ok()).toBeTruthy();
    const activated = await admin.post('/api/table/generate-pin', { data: { table_id: tableId } });
    expect(activated.ok()).toBeTruthy();
    const { pin, session_id } = await activated.json();
    sessionId = session_id;
    expect((await guest.post('/api/table/join', { data: { table_id: tableId, code: pin, name: 'Cliente de dos platos' } })).ok()).toBeTruthy();
    const placed = await guest.post('/api/order/create', { data: { session_id: sessionId, operation_id: randomUUID(), items: [
      { menu_item_id: process.env.E2E_MENU_ITEM_ID, qty: 1, notes: 'Primero' },
      { menu_item_id: process.env.E2E_MENU_ITEM_ID, qty: 2, notes: 'Después' },
    ] } });
    expect(placed.ok()).toBeTruthy();
    const { order_id: orderId } = await placed.json();

    await signIntoDashboard(page, { email: email!, password: password! });
    const card = page.getByRole('region', { name: `Mesa ${tableNumber}`, exact: true });
    await card.getByRole('button', { name: 'Pedidos de la sesión (1)' }).click();
    const modality = card.getByLabel('Modalidad de entrega');
    await expect(modality).toHaveValue('as_ready');
    const modeResponse = page.waitForResponse((response) => response.url().endsWith('/api/orders/delivery-mode'));
    await modality.selectOption('by_course');
    expect((await modeResponse).ok()).toBeTruthy();
    await expect(modality).toHaveValue('by_course');

    const kds = await admin.get('/api/kds');
    expect(kds.ok()).toBeTruthy();
    const { data } = await kds.json();
    const lines = data.filter((line: { order_id: string }) => line.order_id === orderId);
    expect(lines).toHaveLength(2);
    const prepare = (line: { item_id: string }, status: 'preparing' | 'ready', version: number) => admin.post('/api/kds/update', {
      data: { item_id: line.item_id, session_id: sessionId, status, version, operation_id: randomUUID() },
    });
    const readyAlert = page.getByRole('region', { name: 'Alertas de platos listos' }).getByRole('article')
      .filter({ hasText: `Mesa ${tableNumber}` });
    expect((await prepare(lines[0], 'preparing', 0)).ok()).toBeTruthy();
    expect((await prepare(lines[0], 'ready', 1)).ok()).toBeTruthy();
    await page.getByRole('button', { name: 'Actualizar', exact: true }).click();
    await expect(readyAlert).toHaveCount(0);
    expect((await prepare(lines[1], 'preparing', 0)).ok()).toBeTruthy();
    expect((await prepare(lines[1], 'ready', 1)).ok()).toBeTruthy();
    await page.getByRole('button', { name: 'Actualizar', exact: true }).click();
    await expect(readyAlert).toContainText('General · 3 listas');
    const delivered = page.waitForResponse((response) => response.url().endsWith('/api/orders/deliver'));
    await readyAlert.getByRole('button', { name: 'Entregar tiempo completo' }).click();
    expect((await delivered).ok()).toBeTruthy();
    await expect(readyAlert).toHaveCount(0);
    await expect(card).toContainText('2 servidas · 0 pendientes');
    await expect(card.getByLabel('Modalidad de entrega')).toHaveCount(0);
  } finally {
    if (tableId && sessionId) {
      const closure = await admin.post('/api/table/checkout', { data: { table_id: tableId, session_id: sessionId, operation_id: randomUUID() } });
      if (closure.status() === 409) {
        const { closures } = await closure.json();
        if (closures?.[0]) await admin.post('/api/table/operations', { data: {
          action: 'force_close', table_id: tableId, session_id: sessionId, operation_id: randomUUID(),
          reason: 'Limpieza de visita de prueba E2E', pending_revision: closures[0].pending_revision,
        } });
      }
    } else if (tableId) {
      await admin.delete(`/api/admin/tables?id=${encodeURIComponent(tableId)}`);
    }
    await guest.dispose();
    await admin.dispose();
  }
});
