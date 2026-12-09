import { expect, test } from '@playwright/test';

for (const role of ['admin', 'waiter'] as const) test(`${role} finds a reservation, records arrival and opens the session`, async ({ page }) => {
  let status = 'pending';
  await page.addInitScript(() => localStorage.setItem('sb-example-auth-token', JSON.stringify({ access_token: 'test-token', refresh_token: 'test-refresh', expires_at: 4102444800, token_type: 'bearer', user: { id: 'staff', email: 'staff@example.test' } })));
  await page.route('**/api/staff/me', route => route.fulfill({ json: { data: { name: 'Ada', role, isPlatformAdmin: false } } }));
  await page.route('**/api/admin/overview', route => route.fulfill({ json: { tables: [], waiters: [] } }));
  await page.route('**/api/admin/table-operations', route => route.fulfill({ json: { data: { tables: [], waiters: [], audit_events: [], reservations: [{ id: 'reservation', customer_name: 'María', customer_contact: '5551234', access_code: '987654', party_size: 2, starts_at: '2030-01-01T18:00:00Z', ends_at: '2030-01-01T19:00:00Z', status, table_numbers: [4] }] } } }));
  await page.route('**/api/admin/reservations', async route => {
    const body = route.request().postDataJSON();
    if (body.action === 'arrive') { status = 'arrived'; await route.fulfill({ json: { data: { status } } }); }
    else { expect(body.action).toBe('seat'); await route.fulfill({ json: { data: { session_access_code: '123456' } } }); }
  });
  await page.goto('/admin');
  if (role === 'admin') {
    await page.getByRole('button', { name: 'Operación y Reservas' }).click();
    await page.getByRole('button', { name: 'Reservas e historial' }).click();
  } else await page.getByRole('button', { name: 'Reservas', exact: true }).click();
  await page.getByLabel('Buscar reserva por código, nombre o teléfono').fill('5551234');
  await expect(page.getByText('María · 2 personas')).toBeVisible();
  await page.getByRole('button', { name: 'Registrar llegada' }).click();
  await page.getByRole('button', { name: 'Confirmar mesas y abrir sesión' }).click();
  await expect(page.getByText('123456')).toBeVisible();
});
