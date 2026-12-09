import { test, expect } from '@playwright/test';

test('a stale initial view cannot overwrite edits to a reservation', async ({ page }) => {
  await page.addInitScript(() => {
    const networkFetch = window.fetch;
    let viewRequests = 0;
    window.fetch = async (input, init) => {
      const action = input === '/api/reservations' && typeof init?.body === 'string' ? JSON.parse(init.body).action : undefined;
      const initial = action === 'view' && ++viewRequests === 1;
      const response = await networkFetch(input, init);
      // Deliver an old, uncancellable view response after the guest has edited the form.
      if (initial && !init?.signal) {
        await new Promise<void>(resolve => window.addEventListener('release-stale-view', () => resolve(), { once: true }));
      }
      return response;
    };
  });
  await page.route('**/api/reservations', route => {
    const body = route.request().postDataJSON();
    if (body.action === 'view') return route.fulfill({ json: { data: { status: 'pending', party_size: 4, starts_at: '2099-01-01T19:00' } } });
    expect(body).toMatchObject({ action: 'change', party_size: 5 });
    return route.fulfill({ status: 409, json: { error: 'No hay disponibilidad para ese cambio. Tu reserva sigue igual.' } });
  });
  await page.goto('/reservar/gestionar#' + 'a'.repeat(64));
  await expect(page.getByLabel('Personas')).toHaveValue('4');
  await page.getByLabel('Personas').fill('5');
  await page.evaluate(async () => {
    window.dispatchEvent(new Event('release-stale-view'));
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  });
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(page.getByRole('status')).toContainText('Tu reserva sigue igual');
});
