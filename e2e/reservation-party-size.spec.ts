import { expect, test } from '@playwright/test';

test('staff agrees on partial seating and adds a table to the same reservation session', async ({ page }) => {
  const initialTable = { id: 'first-table', table_number: 1, capacity: 2 };
  const extraTable = { id: 'extra-table', table_number: 2, capacity: 3 };
  let partySize = 2;
  let seated = 0;
  let sessionId: string | null = null;
  let waitingSince: string | null = null;
  let extraTableAvailable = false;
  let attached: unknown;
  await page.addInitScript(() => localStorage.setItem('sb-example-auth-token', JSON.stringify({
    access_token: 'test-token', refresh_token: 'test-refresh', expires_at: 4102444800,
    token_type: 'bearer', user: { id: 'staff', email: 'staff@example.test' },
  })));
  await page.route('**/api/staff/me', route => route.fulfill({ json: { data: { name: 'Ada', role: 'admin', isPlatformAdmin: false } } }));
  await page.route('**/api/admin/overview', route => route.fulfill({ json: { tables: [], waiters: [] } }));
  await page.route('**/api/admin/table-operations', route => route.fulfill({ json: { data: {
    tables: [], waiters: [], audit_events: [],
    reservations: [{
      id: 'reservation', customer_name: 'María', party_size: partySize, status: 'arrived',
      starts_at: '2026-12-09T18:00:00Z', ends_at: '2026-12-09T19:00:00Z',
      waiting_since: waitingSince,
      session_opened: Boolean(sessionId), active_waiting_count: sessionId ? partySize - seated : 0,
      table_numbers: seated === 5 ? [1, 2] : [1],
    }],
  } } }));
  await page.route('**/api/admin/reservations**', async route => {
    if (route.request().method() === 'GET') {
      const options = sessionId ? (extraTableAvailable ? [extraTable] : []) : [initialTable];
      const suggested = sessionId && extraTableAvailable ? [extraTable.id] : partySize === 2 ? [initialTable.id] : null;
      await route.fulfill({ json: { data: {
        party_size: partySize, session_id: sessionId, seated_count: seated, waiting_count: partySize - seated,
        available_tables: options, suggested_table_ids: suggested,
      } } });
      return;
    }
    const body = route.request().postDataJSON();
    if (body.action === 'resize_party') partySize = body.party_size;
    if (body.action === 'wait') waitingSince = '2026-12-09T18:00:00Z';
    if (body.action === 'seat') {
      expect(body).toMatchObject({ id: 'reservation', table_ids: [initialTable.id], initially_seated: 2 });
      sessionId = 'same-session';
      waitingSince = null;
      seated = body.initially_seated;
      await route.fulfill({ json: { data: { session_id: sessionId, session_access_code: '456789', table_numbers: [1] } } });
      return;
    }
    if (body.action === 'add_session_tables') {
      attached = body;
      seated = partySize;
    }
    await route.fulfill({ json: { data: { party_size: partySize, session_id: sessionId } } });
  });
  await page.goto('/admin');
  await page.getByRole('button', { name: 'Operación y Reservas' }).click();
  await page.getByRole('button', { name: 'Reservas e historial' }).click();
  await page.getByRole('button', { name: 'Ajustar cantidad y mesas' }).click();
  const dialog = page.getByRole('dialog', { name: 'Cantidad y mesas del grupo' });
  await dialog.getByRole('spinbutton', { name: 'Cantidad de personas' }).fill('5');
  await dialog.getByRole('button', { name: 'Guardar cantidad' }).click();
  await expect(dialog.getByText('No hay una combinación disponible para todo el grupo.')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'El grupo acepta y abre sesión' })).toBeDisabled();
  await dialog.getByRole('button', { name: 'El grupo sigue esperando' }).click();
  await expect(page.getByText('En espera', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Ajustar cantidad y mesas' }).click();
  await dialog.getByRole('checkbox', { name: /Mesa 1/ }).check();
  await dialog.getByRole('button', { name: 'El grupo acepta sentar a 2 personas' }).click();
  await expect(page.getByText('3 personas esperan mesa')).toBeVisible();
  await expect(page.getByText('456789')).toBeVisible();

  extraTableAvailable = true;
  await page.getByRole('button', { name: 'Ajustar cantidad y mesas' }).click();
  await expect(dialog.getByRole('checkbox', { name: /Mesa 2/ })).toBeChecked();
  await dialog.getByRole('button', { name: 'Añadir mesas a la sesión' }).click();
  await expect(page.getByText('Mesas: 1, 2')).toBeVisible();
  await expect(page.getByText('3 personas esperan mesa')).toHaveCount(0);
  expect(attached).toMatchObject({ id: 'reservation', action: 'add_session_tables', table_ids: [extraTable.id] });
});
