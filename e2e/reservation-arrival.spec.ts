import { expect, test } from '@playwright/test';
import { createHash, randomUUID } from 'node:crypto';
import { Client } from 'pg';

const databaseUrl = process.env.RESERVATION_TEST_DATABASE_URL;

for (const scenario of ['early', 'occupied']) {
  test(`a reserved guest scanning an ${scenario} table records arrival and uses the PIN on the same page`, async ({ page, request }) => {
    test.skip(!databaseUrl, 'Requires a dedicated migrated PostgreSQL database.');
    const database = new Client({ connectionString: databaseUrl });
    await database.connect();
    const restaurant = randomUUID(), scannedTable = randomUUID(), alternativeTable = randomUUID(), reservation = randomUUID();
    const earlierPin = '112233', reservedPin = '445566', arrivalCode = '987654';
    const assignedTable = scenario === 'occupied' ? alternativeTable : scannedTable;

    async function startSession(table: string, pin: string) {
      const session = randomUUID();
      const hash = createHash('sha256').update(pin).digest('hex');
      await database.query(`INSERT INTO sessions (id, restaurant_id, table_id, code, session_credential_hash, session_credential_issued_at)
        VALUES ($1,$2,$3,$4,$5,now())`, [session, restaurant, table, pin, hash]);
      await database.query('INSERT INTO session_tables (session_id, table_id, is_primary) VALUES ($1,$2,true)', [session, table]);
      await database.query("UPDATE tables SET status = 'occupied', current_session_id = $1 WHERE id = $2", [session, table]);
      return session;
    }

    try {
      await database.query("INSERT INTO restaurants (id, name, slug) VALUES ($1,'Casa Teburu',$1::uuid::text)", [restaurant]);
      await database.query("INSERT INTO restaurant_settings (restaurant_id, name) VALUES ($1,'Casa Teburu')", [restaurant]);
      await database.query("INSERT INTO tables (id, restaurant_id, table_number, capacity) VALUES ($1,$3,1,4),($2,$3,2,4)", [scannedTable, alternativeTable, restaurant]);
      const startsIn = scenario === 'early' ? '2 hours' : '2 minutes';
      await database.query(`INSERT INTO table_reservations (id, restaurant_id, customer_name, party_size, starts_at, ends_at, status, access_code)
        VALUES ($1,$2,'Ana',2,now() + $3::interval,now() + $3::interval + interval '90 minutes','confirmed',$4)`, [reservation, restaurant, startsIn, arrivalCode]);
      await database.query('INSERT INTO reservation_tables (reservation_id, table_id) VALUES ($1,$2)', [reservation, scannedTable]);
      const earlierSession = scenario === 'occupied' ? await startSession(scannedTable, earlierPin) : null;
      if (earlierSession) {
        const previousGuest = await request.post('/api/table/join', {
          data: { table_id: scannedTable, code: earlierPin, name: 'Comensal anterior' },
        });
        expect(previousGuest.ok(), await previousGuest.text()).toBe(true);
      }

      await page.goto(`/t/${scannedTable}`);
      await page.getByRole('button', { name: 'Tengo una reserva' }).click();
      await page.getByLabel('Código de reserva').fill(arrivalCode);
      await page.getByRole('button', { name: 'Registrar llegada' }).click();
      await expect(page.getByRole('status')).toContainText('Llegada registrada');
      const { rows: [arrival] } = await database.query(`SELECT r.status,
        ARRAY(SELECT id FROM sessions WHERE restaurant_id = r.restaurant_id) AS sessions
        FROM table_reservations r WHERE r.id = $1`, [reservation]);
      expect(arrival).toEqual({ status: 'arrived', sessions: earlierSession ? [earlierSession] : [] });

      if (earlierSession) {
        await page.getByLabel('PIN de sesión').fill(earlierPin);
        await page.getByLabel('Tu nombre').fill('Ana');
        await page.getByRole('button', { name: 'Entrar al menú' }).click();
        await expect(page.getByText('No se pudo validar el acceso a la mesa.', { exact: true })).toBeVisible();
      }

      // Reproduce the state the staff confirmation writes, with the prior group still seated.
      if (earlierSession) await database.query('UPDATE reservation_tables SET table_id = $1 WHERE reservation_id = $2', [assignedTable, reservation]);
      const seatedSession = await startSession(assignedTable, reservedPin);
      await database.query(`INSERT INTO table_operation_events (restaurant_id, operation, result, table_ids, session_id, reservation_id)
        VALUES ($1,'open','success',ARRAY[$2::uuid],$3,$4)`, [restaurant, assignedTable, seatedSession, reservation]);
      await page.route(`**/t/${assignedTable}/menu`, route => route.fulfill({ body: 'Mesa' }));
      await page.getByLabel('PIN de sesión').fill(reservedPin);
      await page.getByLabel('Tu nombre').fill('Ana');
      await page.getByRole('button', { name: 'Entrar al menú' }).click();
      await expect(page).toHaveURL(new RegExp(`/t/${assignedTable}/menu`));
      const { rows: diners } = await database.query('SELECT name, session_id FROM session_users WHERE restaurant_id = $1', [restaurant]);
      const expected = [{ name: 'Ana', session_id: seatedSession }];
      if (earlierSession) expected.push({ name: 'Comensal anterior', session_id: earlierSession });
      expect(diners).toHaveLength(expected.length);
      expect(diners).toEqual(expect.arrayContaining(expected));
    } finally {
      try {
        await database.query('DELETE FROM table_reservations WHERE restaurant_id = $1', [restaurant]);
        await database.query('DELETE FROM sessions WHERE restaurant_id = $1', [restaurant]);
        await database.query('DELETE FROM restaurants WHERE id = $1', [restaurant]);
      } finally {
        await database.end();
      }
    }
  });
}

test('a waiter creates and reassigns a reservation using their available table list', async ({ page }) => {
  const ownedTables = [
    { id: 'first', table_number: 1, capacity: 4, status: 'available' },
    { id: 'second', table_number: 2, capacity: 4, status: 'available' },
  ];
  let reservation: { id: string; customer_name: string; customer_contact: string; party_size: number; starts_at: string; ends_at: string; status: string; table_numbers: number[] } | undefined;
  await page.addInitScript(() => localStorage.setItem('sb-example-auth-token', JSON.stringify({ access_token: 'test-token', refresh_token: 'test-refresh', expires_at: 4102444800, token_type: 'bearer', user: { id: 'staff', email: 'staff@example.test' } })));
  await page.route('**/api/staff/me', route => route.fulfill({ json: { data: { name: 'Ada', role: 'waiter', isPlatformAdmin: false } } }));
  await page.route('**/api/admin/overview', route => route.fulfill({ json: { tables: [], waiters: [] } }));
  await page.route('**/api/admin/table-operations', route => route.fulfill({ json: { data: { tables: ownedTables, waiters: [], audit_events: [], reservations: reservation ? [reservation] : [] } } }));
  await page.route('**/api/admin/reservations', route => {
    const body = route.request().postDataJSON();
    expect(body.id).toBe(reservation?.id);
    expect(body.table_ids).toEqual([reservation ? 'second' : 'first']);
    reservation = { id: 'reservation', customer_name: body.customer_name, customer_contact: body.customer_contact, party_size: body.party_size,
      starts_at: body.starts_at, ends_at: '2099-02-03T19:00:00Z', status: 'confirmed', table_numbers: [reservation ? 2 : 1] };
    return route.fulfill({ json: { data: { id: reservation.id, access_code: '654321' } } });
  });
  await page.goto('/admin');
  await page.getByRole('button', { name: 'Reservas', exact: true }).click();
  await page.getByRole('button', { name: 'Nueva reserva' }).click();
  const form = page.getByRole('dialog');
  await expect(form.getByRole('checkbox')).toHaveCount(2);
  await form.getByRole('checkbox', { name: 'Mesa 1' }).check();
  await form.getByLabel('Cliente').fill('María');
  await form.getByLabel('Teléfono').fill('5551234');
  await form.getByLabel('Personas').fill('2');
  await form.getByLabel('Inicio').fill('2099-02-03T18:00');
  await form.getByRole('button', { name: 'Confirmar reserva' }).click();
  await expect(page.getByText('María · 2 personas')).toBeVisible();
  await page.getByRole('button', { name: 'Editar o reprogramar' }).click();
  await form.getByRole('checkbox', { name: 'Mesa 1' }).uncheck();
  await form.getByRole('checkbox', { name: 'Mesa 2' }).check();
  await form.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(page.getByText('Reserva actualizada.')).toBeVisible();
});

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
