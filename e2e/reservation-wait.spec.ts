import { expect, test } from '@playwright/test';

test('staff keeps a group waiting, offers an alternative, and confirms withdrawal', async ({ page }) => {
  let waiting = false;
  let status = 'arrived';
  let laterStatus = 'confirmed';
  let acceptedConflict = false;
  await page.addInitScript(() => localStorage.setItem('sb-example-auth-token', JSON.stringify({ access_token: 'test-token', refresh_token: 'test-refresh', expires_at: 4102444800, token_type: 'bearer', user: { id: 'staff', email: 'staff@example.test' } })));
  await page.route('**/api/staff/me', route => route.fulfill({ json: { data: { name: 'Ada', role: 'admin', isPlatformAdmin: false } } }));
  await page.route('**/api/admin/overview', route => route.fulfill({ json: { tables: [], waiters: [] } }));
  await page.route('**/api/admin/table-operations', route => route.fulfill({ json: { data: {
    tables: [{ id: 'small', table_number: 2, capacity: 1, status: 'available' }],
    waiters: [],
    audit_events: [],
    reservations: [
      { id: 'reservation', customer_name: 'María', party_size: 2, starts_at: '2020-01-01T18:00:00Z', ends_at: '2020-01-01T19:00:00Z', status, waiting_since: waiting ? '2020-01-01T18:00:00Z' : null, table_numbers: [1] },
      {
        id: 'later', customer_name: 'Pablo', party_size: 2, starts_at: '2030-01-01T18:00:00Z', ends_at: '2030-01-01T19:00:00Z',
        status: laterStatus, waiting_conflict: waiting, table_numbers: [1],
        reservation_conflicts: waiting ? [{
          kind: 'earlier_wait', table_numbers: [1], source_reservation: { id: 'reservation', customer_name: 'María' },
        }] : [],
      },
    ],
  } } }));
  await page.route('**/api/admin/reservations', async route => {
    const body = route.request().postDataJSON();
    if (body.action === 'wait') waiting = true;
    if (body.action === 'withdraw') { waiting = false; status = 'completed'; }
    if (body.id === 'later' && body.action === 'arrive') laterStatus = 'arrived';
    if (body.id === 'later' && body.action === 'seat') acceptedConflict = body.accept_waiting_conflict === true;
    await route.fulfill({ json: { data: { status } } });
  });
  await page.goto('/admin');
  await page.getByRole('button', { name: 'Operación y Reservas' }).click();
  await page.getByRole('button', { name: 'Reservas e historial' }).click();
  await page.getByRole('button', { name: 'Registrar espera' }).click();
  const waitingStatus = page.getByText('En espera', { exact: true });
  await expect(waitingStatus).toBeVisible();
  await expect(page.getByRole('article').filter({ hasText: 'Pablo' }).getByRole('alert')).toContainText('María está en espera');
  await page.getByRole('button', { name: 'Ofrecer mesas alternativas' }).click();
  await expect(page.getByLabel('Mesas alternativas')).toBeVisible();
  await page.getByRole('checkbox', { name: /Mesa 2/ }).check();
  await expect(page.getByRole('button', { name: 'El grupo acepta y abre sesión' })).toBeDisabled();
  await page.getByRole('button', { name: 'Seguir esperando' }).click();
  const later = page.getByRole('article').filter({ hasText: 'Pablo' });
  await later.getByRole('button', { name: 'Registrar llegada' }).click();
  page.once('dialog', dialog => dialog.accept());
  await later.getByRole('button', { name: 'Atender esta reserva pese al conflicto' }).click();
  await expect.poll(() => acceptedConflict).toBe(true);
  await expect(waitingStatus).toBeVisible();
  await page.getByRole('button', { name: 'Registrar retiro' }).click();
  await expect(page.getByText('¿Confirmas que el grupo se retiró? La reserva finalizará y la mesa dejará de estar protegida para este grupo')).toBeVisible();
  await page.getByRole('button', { name: 'Volver', exact: true }).click();
  await expect(waitingStatus).toBeVisible();
  await page.getByRole('button', { name: 'Registrar retiro' }).click();
  await page.getByRole('button', { name: 'Confirmar retiro' }).click();
  await expect(waitingStatus).toHaveCount(0);
  await expect(later.getByRole('alert')).toHaveCount(0);
});
