import { expect, test } from '@playwright/test';

for (const role of ['admin', 'waiter']) {
  test(`the ${role} sees a session conflict until the table is released`, async ({ page }) => {
    let kind: 'projected_session' | 'occupied_at_window' | null = 'projected_session';
    await page.addInitScript(() => localStorage.setItem('sb-example-auth-token', JSON.stringify({
      access_token: 'test-token', refresh_token: 'test-refresh', expires_at: 4102444800,
      token_type: 'bearer', user: { id: 'staff', email: 'staff@example.test' },
    })));
    await page.route('**/api/staff/me', route => route.fulfill({ json: { data: { name: 'Ada', role, isPlatformAdmin: false } } }));
    await page.route('**/api/admin/overview', route => route.fulfill({ json: { tables: [], waiters: [] } }));
    await page.route('**/api/admin/table-operations', route => route.fulfill({ json: { data: {
      tables: [], waiters: [], audit_events: [],
      reservations: [{
        id: 'later', customer_name: 'Pablo', party_size: 2, table_numbers: [1, 2], status: 'confirmed',
        starts_at: '2030-01-01T18:00:00Z', ends_at: '2030-01-01T19:00:00Z', reservation_timezone: 'America/Bogota',
        reservation_conflicts: kind ? [{
          kind, table_numbers: [2], source_reservation: { id: 'earlier', customer_name: 'María' },
          projected_until: kind === 'projected_session' ? '2030-01-01T18:20:00Z' : null,
        }] : [],
      }],
    } } }));
    await page.goto('/admin');
    if (role === 'admin') {
      await page.getByRole('button', { name: 'Operación y Reservas' }).click();
      await page.getByRole('button', { name: 'Reservas e historial' }).click();
    } else {
      await page.getByRole('button', { name: 'Reservas', exact: true }).click();
    }

    const later = page.getByRole('article').filter({ hasText: 'Pablo' });
    const alert = later.getByRole('alert');
    await expect(alert).toContainText('La sesión de María podría cruzarse con esta reserva en la mesa 2');
    await expect(alert).toContainText(/1:20/);
    kind = 'occupied_at_window';
    await page.getByRole('button', { name: 'Actualizar' }).click();
    await expect(alert).toContainText('La sesión de María sigue ocupando la mesa 2');
    await expect(alert).not.toContainText('Fin estimado');
    kind = null;
    await page.getByRole('button', { name: 'Actualizar' }).click();
    await expect(alert).toHaveCount(0);
    await expect(later).toBeVisible();
  });
}
