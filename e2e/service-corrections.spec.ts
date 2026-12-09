import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';

const credentials = (role: string) => ({
  email: process.env[`E2E_${role}_EMAIL`]!,
  password: process.env[`E2E_${role}_PASSWORD`]!,
});

async function signIn(page: Page, role: string) {
  const { email, password } = credentials(role);
  await page.goto('/admin/login');
  await page.locator('input[type=email]').fill(email);
  await page.locator('input[type=password]').fill(password);
  await page.getByRole('button', { name: 'Iniciar Sesión' }).click();
  await expect(page).toHaveURL(/\/admin$/);
}

test('the administrator can change the salon delay threshold', async ({ page }) => {
  const { email, password } = credentials('ADMIN');
  if ((!email || !password) && process.env.E2E_REQUIRE_FULL === 'true') throw new Error('The admin fixture is required');
  test.skip(!email || !password, 'A dedicated admin fixture is required');

  await signIn(page, 'ADMIN');
  await page.getByRole('button', { name: 'Ajustes Globales', exact: true }).click();
  const threshold = page.getByLabel('Umbral de demora en el salón (minutos)');
  await expect(threshold).toHaveValue(/^\d+$/);
  const previous = await threshold.inputValue();
  const changed = previous === '7' ? '8' : '7';
  const save = async (value: string) => {
    await threshold.fill(value);
    await expect(threshold).toHaveValue(value);
    const [response] = await Promise.all([
      page.waitForResponse((request) => request.url().endsWith('/api/admin/settings') && request.request().method() === 'PATCH'),
      page.getByRole('button', { name: 'Guardar Ajustes Globales' }).click(),
    ]);
    expect(response.ok()).toBeTruthy();
    expect((await response.json()).data.service_delay_minutes).toBe(Number(value));
  };

  try {
    await save(changed);
    await page.reload();
    await page.getByRole('button', { name: 'Ajustes Globales', exact: true }).click();
    await expect(threshold).toHaveValue(changed);
  } finally {
    await save(previous);
  }
});

test('kitchen and waiter correct individual units while preserving the original confirmation', async ({ playwright, browser, page, baseURL }) => {
  const missing = ['ADMIN', 'KITCHEN', 'WAITER'].some((role) => {
    const { email, password } = credentials(role);
    return !email || !password;
  }) || !process.env.E2E_SUPABASE_URL || !process.env.E2E_SUPABASE_ANON_KEY ||
    !process.env.E2E_WAITER_ID || !process.env.E2E_MENU_ITEM_ID;
  if (missing && process.env.E2E_REQUIRE_FULL === 'true') throw new Error('Full service correction fixtures are required');
  test.skip(missing, 'Dedicated staff, Supabase and menu fixtures are required');

  const auth = await playwright.request.newContext({
    baseURL: process.env.E2E_SUPABASE_URL, extraHTTPHeaders: { apikey: process.env.E2E_SUPABASE_ANON_KEY! },
  });
  const signInResponse = await auth.post('/auth/v1/token?grant_type=password', { data: credentials('ADMIN') });
  expect(signInResponse.ok()).toBeTruthy();
  const { access_token } = await signInResponse.json();
  await auth.dispose();
  const admin = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { Authorization: `Bearer ${access_token}` } });
  const guest = await playwright.request.newContext({ baseURL });
  const waiter = await browser.newPage({ baseURL });
  const tableNumber = 900000 + parseInt(randomUUID().slice(0, 8), 16) % 100000;
  let tableId: string | undefined;
  let sessionId: string | undefined;

  try {
    const table = await admin.post('/api/admin/tables', { data: { table_number: tableNumber, capacity: 2 } });
    expect(table.status()).toBe(201);
    tableId = (await table.json()).data.id;
    const assigned = await admin.patch('/api/admin/tables', {
      data: { id: tableId, assigned_waiter_id: process.env.E2E_WAITER_ID },
    });
    expect(assigned.ok()).toBeTruthy();
    const activated = await admin.post('/api/table/generate-pin', { data: { table_id: tableId } });
    expect(activated.ok()).toBeTruthy();
    const { pin, session_id } = await activated.json();
    sessionId = session_id;
    const joined = await guest.post('/api/table/join', { data: { table_id: tableId, code: pin, name: 'Cliente de prueba' } });
    expect(joined.ok()).toBeTruthy();
    const ordered = await guest.post('/api/order/create', {
      data: { session_id: sessionId, operation_id: randomUUID(), items: [{ menu_item_id: process.env.E2E_MENU_ITEM_ID, qty: 2 }] },
    });
    expect(ordered.ok()).toBeTruthy();

    await Promise.all([signIn(page, 'KITCHEN'), signIn(waiter, 'WAITER')]);
    const ticket = page.getByRole('article').filter({ hasText: `Mesa ${tableNumber}` });
    await ticket.getByRole('button', { name: 'Iniciar', exact: true }).click();
    await ticket.getByRole('button', { name: 'Marcar listo' }).click();
    const alerts = waiter.getByRole('region', { name: 'Alertas de platos listos' });
    const alert = alerts.getByRole('article').filter({ hasText: `Mesa ${tableNumber}` });
    await expect(alert).toContainText('2 listas · 2 pendientes', { timeout: 15000 });
    await expect(alert).toContainText(/\d+ min \d+ s de espera/);
    await alert.getByRole('button', { name: 'Confirmar entrega' }).click();
    await expect(alert).toContainText('1 listas · 1 pendientes');
    await expect(alert).toContainText(/\d+ min \d+ s de espera/);
    await expect(ticket).toContainText('Servidas 1', { timeout: 15000 });
    await ticket.getByRole('button', { name: 'Devolver a preparación' }).click();
    const preparation = ticket.getByRole('form', { name: 'Devolver a preparación' });
    await preparation.getByLabel('Motivo de la corrección').fill('Falta cocción');
    await preparation.getByRole('button', { name: 'Guardar corrección' }).click();
    await expect(ticket).toContainText('Listas 1 · Por preparar 1 · Servidas 1');
    await expect(alert).toHaveCount(0, { timeout: 15000 });

    await ticket.getByRole('button', { name: 'Marcar listo' }).click();
    await expect(alert).toContainText('1 listas · 1 pendientes', { timeout: 15000 });
    await alert.getByRole('button', { name: 'Confirmar entrega' }).click();
    await expect(alert).toHaveCount(0);
    const salonTable = waiter.getByRole('region', { name: `Mesa ${tableNumber}`, exact: true });
    await salonTable.getByRole('button', { name: 'Pedidos de la sesión (1)' }).click();
    await expect(salonTable).toContainText('2 servidas · 0 pendientes');
    await salonTable.getByText('Historial de entregas', { exact: true }).click();
    const confirmations = salonTable.getByRole('button', { name: 'Corregir entrega' });
    await expect(confirmations).toHaveCount(2);
    await confirmations.first().click();
    const correction = salonTable.getByRole('form', { name: 'Corregir entrega' });
    await correction.getByLabel('Motivo de la corrección').fill('La segunda unidad no salió');
    await correction.getByRole('button', { name: 'Guardar corrección' }).click();
    await expect(salonTable).toContainText('1 servidas · 1 pendientes');
    await expect(salonTable).toContainText('La segunda unidad no salió');
    await expect(salonTable.getByText('1 unidad confirmada', { exact: false })).toHaveCount(2);
    await expect(alert).toContainText('1 listas · 1 pendientes');
    await alert.getByRole('button', { name: 'Confirmar entrega' }).click();
    await expect(alert).toHaveCount(0);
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
            reason: 'Limpieza de visita de prueba', pending_revision: closures[0].pending_revision,
          } });
        }
      }
    } else if (tableId) {
      await admin.delete(`/api/admin/tables?id=${encodeURIComponent(tableId)}`);
    }
    await Promise.all([guest.dispose(), admin.dispose(), waiter.close()]);
  }
});
