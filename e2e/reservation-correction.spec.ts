import { expect, test } from '@playwright/test';

for (const onTime of [true, false]) {
  test(`a waiter records a missed ${onTime ? 'on-time' : 'late'} arrival`, async ({ page }) => {
    let status = 'no_show';
    let waitingSince: string | null = null;
    await page.addInitScript(() => localStorage.setItem('sb-example-auth-token', JSON.stringify({
      access_token: 'test-token', refresh_token: 'test-refresh', expires_at: 4102444800,
      token_type: 'bearer', user: { id: 'staff', email: 'staff@example.test' },
    })));
    await page.route('**/api/staff/me', route => route.fulfill({ json: { data: { name: 'Ada', role: 'waiter', isPlatformAdmin: false } } }));
    await page.route('**/api/admin/overview', route => route.fulfill({ json: { tables: [], waiters: [] } }));
    await page.route('**/api/admin/table-operations', route => route.fulfill({ json: { data: {
      tables: [{ id: 'table', table_number: 1, status: 'occupied', current_session_id: 'other-group' }],
      reservations: [{
        id: 'reservation', customer_name: 'María', party_size: 2, starts_at: '2020-01-01T18:00:00Z',
        ends_at: '2020-01-01T19:00:00Z', status, waiting_since: waitingSince, table_numbers: [1],
        reservation_timezone: 'America/Bogota',
      }],
    } } }));
    const arrival = onTime ? '2020-01-01T13:30' : '2020-01-01T13:31';
    await page.route('**/api/admin/reservations', async route => {
      expect(route.request().method()).toBe('PATCH');
      expect(route.request().postDataJSON()).toEqual({
        id: 'reservation', action: 'correct_arrival', actual_arrival_at: arrival,
      });
      status = onTime ? 'arrived' : 'no_show';
      waitingSince = onTime ? '2020-01-01T19:30:00Z' : null;
      await route.fulfill({ json: { data: { status, waiting_since: waitingSince } } });
    });
    page.on('dialog', async dialog => { await dialog.dismiss(); throw new Error('Unexpected confirmation'); });
    await page.goto('/admin');
    await page.getByRole('button', { name: 'Reservas', exact: true }).click();
    const card = page.getByRole('article').filter({ hasText: 'María' });
    await expect(card.getByText('No presentada')).toBeVisible();
    await card.getByRole('button', { name: 'Corregir llegada' }).click();
    await card.getByLabel('Hora real de llegada').fill(arrival);
    await card.getByRole('button', { name: 'Guardar llegada' }).click();
    await expect(page.getByText(onTime ? 'Llegada corregida. El grupo está en espera.' : 'Llegada tardía registrada.')).toBeVisible();
    if (onTime) await expect(card.getByText('En espera', { exact: true })).toBeVisible();
    else {
      await expect(card.getByText('No presentada')).toBeVisible();
      await expect(card.getByText(/nueva atención/)).toBeVisible();
    }
  });
}
