import { randomInt, randomUUID } from 'node:crypto';
import { expect, request, test, type Locator, type Page } from '@playwright/test';
import type { ReadyItemAlert } from '../src/lib/ready-item-alerts';

async function signIn(page: Page, email: string, password: string) {
  await page.goto('/admin/login');
  await page.locator('input[type=email]').fill(email);
  await page.locator('input[type=password]').fill(password);
  await page.getByRole('button', { name: 'Iniciar Sesión' }).click();
  await expect(page).toHaveURL(/\/admin$/);
}

async function submitCancellation(page: Page, line: Locator, reason: string) {
  await line.getByRole('button', { name: 'Cancelar unidades', exact: true }).click();
  const form = line.getByRole('form', { name: /^Cancelar unidades de/ });
  await form.getByLabel('Unidades a cancelar').fill('1');
  await form.getByLabel('Motivo de cancelación').fill(reason);
  const response = page.waitForResponse((reply) => reply.url().endsWith('/api/kds/update') && reply.request().method() === 'POST');
  await form.getByRole('button', { name: 'Confirmar cancelación' }).click();
  expect((await response).ok()).toBeTruthy();
}

test('admin and kitchen cancel pending units while the ready unit stays in the guest account', async ({ baseURL, browser, page }) => {
  const {
    E2E_SUPABASE_URL: authUrl, E2E_SUPABASE_ANON_KEY: authKey, E2E_MENU_ITEM_ID: menuItemId,
    E2E_ADMIN_EMAIL: adminEmail, E2E_ADMIN_PASSWORD: adminPassword, E2E_WAITER_ID: waiterId,
    E2E_KITCHEN_EMAIL: kitchenEmail, E2E_KITCHEN_PASSWORD: kitchenPassword,
  } = process.env;
  if (!authUrl || !authKey || !menuItemId || !adminEmail || !adminPassword || !waiterId || !kitchenEmail || !kitchenPassword) {
    test.skip(true, 'A dedicated restaurant fixture with admin, kitchen and assigned waiter is required');
    return;
  }

  const auth = await request.newContext({ baseURL: authUrl, extraHTTPHeaders: { apikey: authKey } });
  const token = await auth.post('/auth/v1/token?grant_type=password', { data: { email: adminEmail, password: adminPassword } });
  expect(token.ok()).toBeTruthy();
  const { access_token: adminToken } = await token.json();
  await auth.dispose();
  const admin = await request.newContext({ baseURL, extraHTTPHeaders: { Authorization: `Bearer ${adminToken}` } });
  const guest = await request.newContext({ baseURL });
  const kitchenContext = await browser.newContext({ baseURL });
  const tableNumber = randomInt(800000, 2000000000);
  const note = `Cancelación E2E ${randomUUID()}`;
  let tableId: string | undefined;
  let sessionId: string | undefined;

  type Line = { session_id: string; item_id: string; order_id: string; version: number; pending_quantity: number };
  const linesInSession = async () => {
    const result = await admin.get('/api/kds');
    expect(result.ok()).toBeTruthy();
    return ((await result.json()).data as Line[]).filter((line) => line.session_id === sessionId);
  };
  const update = (line: Line, status: 'preparing' | 'ready' | 'cancelled', quantity?: number) => admin.post('/api/kds/update', {
    data: { item_id: line.item_id, session_id: line.session_id, version: line.version,
      status, quantity, reason: status === 'cancelled' ? 'Limpieza de visita E2E' : undefined, operation_id: randomUUID() },
  });
  const checkout = () => admin.post('/api/table/checkout', {
    data: { table_id: tableId, session_id: sessionId, operation_id: randomUUID() },
  });

  try {
    const created = await admin.post('/api/admin/tables', { data: { table_number: tableNumber, capacity: 2 } });
    expect(created.status()).toBe(201);
    tableId = (await created.json()).data.id;
    expect((await admin.patch('/api/admin/tables', { data: { id: tableId, assigned_waiter_id: waiterId } })).ok()).toBeTruthy();
    const opened = await admin.post('/api/table/generate-pin', { data: { table_id: tableId } });
    expect(opened.ok()).toBeTruthy();
    const { pin, session_id: openedId } = await opened.json();
    sessionId = openedId;
    expect((await guest.post('/api/table/join', { data: { table_id: tableId, code: pin, name: 'Alicia E2E' } })).ok()).toBeTruthy();
    const order = await guest.post('/api/order/create', { data: { items: [{ menu_item_id: menuItemId, qty: 3, notes: note }] } });
    expect(order.ok()).toBeTruthy();
    const { order_id: orderId } = await order.json();

    expect((await update((await linesInSession())[0], 'preparing')).ok()).toBeTruthy();
    expect((await update((await linesInSession())[0], 'ready', 1)).ok()).toBeTruthy();
    await signIn(page, adminEmail, adminPassword);
    await page.getByRole('button', { name: 'Salón y Mesas', exact: true }).click();
    const cardHeading = page.getByRole('heading', { name: `Mesa ${tableNumber}`, exact: true });
    const orderToggle = page.getByRole('button', { name: 'Pedidos activos (1)', exact: true });
    const tableCard = page.locator('div').filter({ has: cardHeading }).filter({ has: orderToggle }).last();
    await tableCard.getByRole('button', { name: 'Pedidos activos (1)', exact: true }).click();
    const salonLine = tableCard.getByRole('listitem').filter({ hasText: note }).last();
    await submitCancellation(page, salonLine, 'Ingrediente no disponible');
    await expect(salonLine).toContainText('2 pendientes');

    const kitchenPage = await kitchenContext.newPage();
    await signIn(kitchenPage, kitchenEmail, kitchenPassword);
    const ticket = kitchenPage.getByRole('article').filter({ hasText: note });
    await submitCancellation(kitchenPage, ticket, 'Sin otra porción');
    await expect(ticket).toContainText('Listas 1');
    await expect(ticket).toContainText('Canceladas 2');

    const floor = await admin.get('/api/salon');
    expect(floor.ok()).toBeTruthy();
    const alerts = (await floor.json()).ready_item_alerts as ReadyItemAlert[];
    const alert = alerts.find((candidate) => candidate.order_id === orderId);
    expect(alert).toMatchObject({ servable_quantity: 1, pending_quantity: 1 });
    const selection = await guest.get('/api/table/orders');
    expect(selection.ok()).toBeTruthy();
    const { data: [consumption] } = await selection.json();
    expect(consumption.qty).toBe(1);
    const bill = await guest.get('/api/table/bill');
    expect(bill.ok()).toBeTruthy();
    expect((await bill.json()).data.total).toBe(consumption.price);
  } finally {
    if (sessionId) {
      for (const line of await linesInSession()) {
        await update(line, 'cancelled', line.pending_quantity);
      }
      await checkout();
    } else if (tableId) {
      await admin.delete(`/api/admin/tables?id=${encodeURIComponent(tableId)}`);
    }
    await guest.dispose();
    await admin.dispose();
    await kitchenContext.close();
  }
});
