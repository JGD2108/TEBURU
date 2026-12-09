import { test, expect } from '@playwright/test';
import { Client } from 'pg';
import { randomUUID } from 'node:crypto';

const databaseUrl = process.env.RESERVATION_TEST_DATABASE_URL;
test.skip(!databaseUrl, 'Requires a dedicated migrated PostgreSQL database.');
test('a customer requests a reservation through the booking form', async ({ page }) => {
  const client = new Client({ connectionString: databaseUrl });
  await client.connect();
  const restaurant = randomUUID(); const table = randomUUID(); const slug = `reserva-${restaurant}`;
  try {
    await client.query("INSERT INTO restaurants (id,name,slug,status) VALUES ($1,'Restaurante de prueba',$2,'active')", [restaurant, slug]);
    await client.query("INSERT INTO restaurant_settings (restaurant_id,name,reservation_timezone,reservation_duration_minutes) VALUES ($1,'Restaurante de prueba','America/Bogota',90)", [restaurant]);
    await client.query('INSERT INTO tables (id,restaurant_id,table_number,capacity) VALUES ($1,$2,999,4)', [table, restaurant]);
    await page.goto('/reservar');
    await page.waitForTimeout(2000);
    await page.getByLabel('Restaurante (identificador)').fill(slug);
    await page.getByLabel('Nombre de contacto').fill('Ana');
    await page.getByLabel('Teléfono').fill('3001234567');
    await page.getByLabel('Personas').fill('4');
    await page.getByLabel('Fecha y hora').fill('2099-01-01T19:00');
    await page.getByRole('button', { name: 'Consultar disponibilidad' }).click();
    await expect(page.getByText('Mesas propuestas: 999.')).toBeVisible();
    await expect(page.getByText('Zona horaria: America/Bogota')).toBeVisible();
    await page.getByRole('button', { name: 'Solicitar reserva', exact: true }).click();
    await expect(page.getByRole('status')).toContainText('Guarda tu código de reserva');
    await page.getByRole('link', { name: 'Gestionar mi reserva' }).click();
    await expect(page.getByText('Estado: pending')).toBeVisible();
    await page.getByLabel('Personas').fill('5');
    await page.getByRole('button', { name: 'Guardar cambios' }).click();
    await expect(page.getByRole('status')).toContainText('Tu reserva sigue igual');
    await page.reload();
    await expect(page.getByLabel('Personas')).toHaveValue('4');
    await page.getByLabel('Personas').fill('2');
    await page.getByRole('button', { name: 'Guardar cambios' }).click();
    await expect(page.getByRole('status')).toContainText('Reserva actualizada');
    await page.getByRole('button', { name: 'Cancelar reserva' }).click();
    await expect(page.getByText('Estado: cancelled')).toBeVisible();
  } finally { await client.query('DELETE FROM table_operation_events WHERE restaurant_id = $1', [restaurant]); await client.query('DELETE FROM table_reservations WHERE restaurant_id = $1', [restaurant]); await client.query('DELETE FROM restaurants WHERE id = $1', [restaurant]); await client.end(); }
});

test('simultaneous customers cannot both book the last table and preview offers alternate times', async ({ page, request }) => {
  const client = new Client({ connectionString: databaseUrl }); await client.connect();
  const restaurant = randomUUID(); const table = randomUUID(); const slug = `reserva-${restaurant}`;
  try {
    await client.query("INSERT INTO restaurants (id,name,slug,status) VALUES ($1,'Restaurante de prueba',$2,'active')", [restaurant, slug]);
    await client.query("INSERT INTO restaurant_settings (restaurant_id,name,reservation_timezone,reservation_duration_minutes) VALUES ($1,'Restaurante de prueba','America/Bogota',90)", [restaurant]);
    await client.query('INSERT INTO tables (id,restaurant_id,table_number,capacity) VALUES ($1,$2,999,4)', [table, restaurant]);
    const booking = { slug, starts_at: '2099-01-01T19:00', party_size: 4, customer_name: 'Ana', customer_contact: '3001234567' };
    const preview = await request.post('/api/reservations', { data: { ...booking, action: 'preview' } });
    const proposed = (await preview.json()).data.tables.map((item: { id: string }) => item.id);
    const responses = await Promise.all([request.post('/api/reservations', { data: { ...booking, action: 'book', table_ids: proposed } }), request.post('/api/reservations', { data: { ...booking, action: 'book', table_ids: proposed } })]);
    expect(responses.map(response => response.status()).sort()).toEqual([200, 409]);
    const rejected = responses.find(response => response.status() === 409)!;
    expect((await rejected.json()).data.alternatives.length).toBeGreaterThan(0);
    await page.goto('/reservar');
    await page.getByLabel('Restaurante (identificador)').fill(slug);
    await page.getByLabel('Nombre de contacto').fill('Eva');
    await page.getByLabel('Teléfono').fill('3001234567');
    await page.getByLabel('Personas').fill('4');
    await page.getByLabel('Fecha y hora').fill(booking.starts_at);
    await page.getByRole('button', { name: 'Consultar disponibilidad' }).click();
    await expect(page.getByRole('heading', { name: 'Otros horarios disponibles' })).toBeVisible();
    await page.getByRole('button', { name: '2099-01-01 21:00' }).click();
    await expect(page.getByLabel('Fecha y hora')).toHaveValue('2099-01-01T21:00');
    await expect(page.getByText('Mesas propuestas: 999.')).toBeVisible();
  } finally { await client.query('DELETE FROM table_operation_events WHERE restaurant_id = $1', [restaurant]); await client.query('DELETE FROM table_reservations WHERE restaurant_id = $1', [restaurant]); await client.query('DELETE FROM restaurants WHERE id = $1', [restaurant]); await client.end(); }
});
