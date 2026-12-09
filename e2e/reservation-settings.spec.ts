import { expect, test } from '@playwright/test';

test('an administrator saves reservation settings and sees the affected bookings in the agenda', async ({ page }) => {
  let settings = {
    id: 'settings', name: 'Teburu', logo_url: '', primary_color: '', service_delay_minutes: 15,
    reservation_timezone: 'America/Bogota', reservation_early_open_minutes: 15, reservation_no_show_minutes: 30,
    reservation_minimum_notice_minutes: 0, reservation_duration_minutes: 90,
  };
  let duration = 45;
  await page.addInitScript(() => localStorage.setItem('sb-example-auth-token', JSON.stringify({
    access_token: 'test-token', refresh_token: 'test-refresh', expires_at: 4102444800,
    token_type: 'bearer', user: { id: 'staff', email: 'staff@example.test' },
  })));
  await page.route('**/api/staff/me', route => route.fulfill({ json: { data: { name: 'Ada', role: 'admin' } } }));
  await page.route('**/api/admin/overview', route => route.fulfill({ json: { tables: [], waiters: [] } }));
  await page.route('**/api/admin/settings', async route => {
    if (route.request().method() === 'PATCH') {
      settings = route.request().postDataJSON();
      expect(settings).toMatchObject({
        reservation_timezone: 'America/Los_Angeles', reservation_early_open_minutes: 20, reservation_no_show_minutes: 25,
        reservation_minimum_notice_minutes: 60, reservation_duration_minutes: 110,
      });
    }
    await route.fulfill({ json: { data: settings } });
  });
  await page.route('**/api/admin/table-operations', route => route.fulfill({ json: { data: {
    tables: [{ id: 'table-one', table_number: 1, status: 'available', capacity: 2 }],
    reservations: [{
      id: 'ana', customer_name: 'Ana', customer_contact: '1234', party_size: 2, status: 'confirmed',
      starts_at: '2099-01-06T02:00:00Z', ends_at: '2099-01-06T03:50:00Z', starts_at_local: '2099-01-05T18:00',
      scheduled_conflict: true, uses_default_duration: true, table_numbers: [1], reservation_timezone: settings.reservation_timezone,
    }, {
      id: 'beto', customer_name: 'Beto', customer_contact: '5678', party_size: 2, status: 'confirmed',
      starts_at: '2099-01-06T04:00:00Z', ends_at: duration === 45 ? '2099-01-06T04:45:00Z' : '2099-01-06T04:30:00Z',
      starts_at_local: '2099-01-05T20:00',
      scheduled_conflict: true, uses_default_duration: false, table_numbers: [1], reservation_timezone: settings.reservation_timezone,
    }],
  } } }));
  await page.route('**/api/admin/reservations', async route => {
    expect(route.request().method()).toBe('POST');
    expect(route.request().postDataJSON()).toMatchObject({ id: 'beto', duration_minutes: 30 });
    duration = 30;
    await route.fulfill({ json: { data: { id: 'beto' } } });
  });

  await page.goto('/admin');
  await page.getByRole('button', { name: 'Ajustes Globales', exact: true }).click();
  const margin = page.getByLabel('Margen previo de protección (minutos)');
  const tolerance = page.getByLabel('Tolerancia de llegada (minutos)');
  await expect(margin).toHaveValue('15');
  await expect(tolerance).toHaveValue('30');
  await margin.fill('20');
  await tolerance.fill('25');
  await page.getByLabel('Anticipación mínima (minutos)').fill('60');
  await page.getByLabel('Duración predeterminada (minutos)').fill('110');
  await page.getByLabel('Zona horaria del restaurante').fill('America/Los_Angeles');
  await page.getByRole('button', { name: 'Guardar Ajustes Globales' }).click();
  await expect(page.getByRole('status')).toHaveText('Ajustes guardados correctamente.');

  await page.getByRole('button', { name: 'Operación y Reservas' }).click();
  await page.getByRole('button', { name: 'Reservas e historial' }).click();
  const ana = page.getByRole('article').filter({ hasText: 'Ana' });
  const beto = page.getByRole('article').filter({ hasText: 'Beto' });
  await expect(ana.getByRole('alert')).toHaveText('Cruce de horarios con otra reserva en estas mesas.');
  await expect(beto.getByRole('alert')).toHaveText('Cruce de horarios con otra reserva en estas mesas.');
  await expect(ana).toContainText('6:00 p. m.');
  await expect(beto).toContainText('8:00 p. m.');
  await beto.getByRole('button', { name: 'Editar' }).click();
  const customDuration = page.getByLabel('Duración personalizada (minutos)');
  await expect(customDuration).toHaveValue('45');
  await customDuration.fill('30');
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(page.getByText('Reserva actualizada.')).toBeVisible();
});
