import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const staff = vi.hoisted(() => ({
  role: 'admin', userId: '', restaurantId: '', name: 'Ada', isPlatformAdmin: false,
}));
vi.mock('@/lib/auth', () => ({
  requireRole: async () => staff,
  isAuthorizationFailure: (value: unknown) => value instanceof Response,
}));

const url = process.env.RESERVATION_LIFECYCLE_TEST_DATABASE_URL;

describe.skipIf(!url)('reservation settings against PostgreSQL', () => {
  let db: typeof import('./db');
  let settings: typeof import('@/app/api/admin/settings/route');
  let reservations: typeof import('@/app/api/admin/reservations/route');
  let tableId: string;
  let settingsId: string;

  beforeAll(async () => {
    vi.stubEnv('DATABASE_URL', url);
    db = await import('./db');
    settings = await import('@/app/api/admin/settings/route');
    reservations = await import('@/app/api/admin/reservations/route');
    staff.restaurantId = randomUUID();
    staff.userId = randomUUID();
    tableId = randomUUID();
    await db.query("INSERT INTO restaurants (id, name, slug) VALUES ($1, 'Settings integration', $1::uuid::text)", [staff.restaurantId]);
    await db.query("INSERT INTO staff (user_id, restaurant_id, role, name) VALUES ($1, $2, 'admin', 'Ada')", [staff.userId, staff.restaurantId]);
    await db.query('INSERT INTO tables (id, restaurant_id, table_number) VALUES ($1, $2, 1)', [tableId, staff.restaurantId]);
    const { rows: [row] } = await db.query("INSERT INTO restaurant_settings (restaurant_id, name) VALUES ($1, 'Settings integration') RETURNING id", [staff.restaurantId]);
    settingsId = row.id;
  });

  afterAll(async () => {
    if (!db) return;
    try {
      await db.query('DELETE FROM table_reservations WHERE restaurant_id = $1', [staff.restaurantId]);
      await db.query('DELETE FROM restaurants WHERE id = $1', [staff.restaurantId]);
    } finally {
      await db.default.end();
      vi.unstubAllEnvs();
    }
  });

  const write = (path: string, method: string, data: unknown) => new Request('http://localhost/api/admin/' + path, {
    method, body: JSON.stringify(data),
  });
  const read = (path: string) => new Request('http://localhost/api/admin/' + path);
  const save = (data: Record<string, unknown>) => settings.PATCH(write('settings', 'PATCH', {
    id: settingsId, name: 'Settings integration', reservation_early_open_minutes: 15,
    reservation_no_show_minutes: 30, ...data,
  }));
  const book = (data: Record<string, unknown>) => reservations.POST(write('reservations', 'POST', {
    customer_name: 'Grupo', customer_contact: '1234', party_size: 2, table_ids: [tableId], ...data,
  }));

  it('updates existing default bookings, keeps custom durations and flags overlaps without moving bookings', async () => {
    const first = await book({ starts_at: '2099-01-05T18:00' });
    expect(first.status, await first.clone().text()).toBe(200);
    const { data: defaultBooking } = await first.json();
    const second = await book({ starts_at: '2099-01-05T20:00', duration_minutes: 45 });
    expect(second.status, await second.clone().text()).toBe(200);
    const { data: customBooking } = await second.json();

    const updated = await save({
      reservation_timezone: 'America/New_York', reservation_early_open_minutes: 20,
      reservation_no_show_minutes: 25, reservation_minimum_notice_minutes: 60, reservation_duration_minutes: 110,
    });
    expect(updated.status, await updated.clone().text()).toBe(200);
    await expect(settings.GET(read('settings')).then(r => r.json())).resolves.toMatchObject({
      data: {
        reservation_timezone: 'America/New_York', reservation_early_open_minutes: 20,
        reservation_no_show_minutes: 25, reservation_minimum_notice_minutes: 60, reservation_duration_minutes: 110,
      },
    });
    const overview = await import('@/app/api/admin/table-operations/route');
    const response = await overview.GET(read('table-operations'));
    expect(response.status, await response.clone().text()).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      data: { reservations: [
        { id: defaultBooking.id, status: 'confirmed', starts_at: '2099-01-05T23:00:00.000Z', ends_at: '2099-01-06T00:50:00.000Z', table_numbers: [1], scheduled_conflict: true, uses_default_duration: true },
        { id: customBooking.id, status: 'confirmed', starts_at: '2099-01-06T01:00:00.000Z', ends_at: '2099-01-06T01:45:00.000Z', table_numbers: [1], scheduled_conflict: true, uses_default_duration: false },
      ] },
    });
  });

  it('expires a booking after reducing tolerance and applies the current duration if staff corrects its arrival', async () => {
    expect((await save({ reservation_no_show_minutes: 30, reservation_duration_minutes: 90 })).status).toBe(200);
    const { rows: [clock] } = await db.query(`SELECT now() - interval '20 minutes' AS starts_at`);
    const startsAt = clock.starts_at.toISOString();
    const booked = await book({ starts_at: startsAt });
    expect(booked.status, await booked.clone().text()).toBe(200);
    const { data: { id } } = await booked.json();
    const getBooking = async () => {
      const { data } = await reservations.GET(read('reservations')).then(response => response.json());
      return data.find((booking: { id: string }) => booking.id === id);
    };

    expect((await save({ reservation_no_show_minutes: 10 })).status).toBe(200);
    await expect(getBooking()).resolves.toMatchObject({ status: 'no_show' });
    expect((await save({ reservation_no_show_minutes: 40, reservation_duration_minutes: 120 })).status).toBe(200);
    await expect(getBooking()).resolves.toMatchObject({ status: 'no_show' });

    const corrected = await reservations.PATCH(write('reservations', 'PATCH', {
      id, action: 'correct_arrival', actual_arrival_at: startsAt,
    }));
    expect(corrected.status, await corrected.clone().text()).toBe(200);
    await expect(getBooking()).resolves.toMatchObject({
      status: 'arrived', ends_at: new Date(clock.starts_at.valueOf() + 120 * 60_000).toISOString(),
    });
  });

  it('uses new settings for public availability and rejects an invalid timezone', async () => {
    const publicReservations = await import('@/app/api/reservations/route');
    const publicRequest = (starts_at: string, action = 'preview') => publicReservations.POST(new Request('http://localhost/api/reservations', {
      method: 'POST',
      body: JSON.stringify({
        action, starts_at, slug: staff.restaurantId, party_size: 2, customer_name: 'Cliente',
        customer_contact: '5678', table_ids: [tableId],
      }),
    }));
    expect((await save({ reservation_timezone: 'America/Los_Angeles', reservation_duration_minutes: 90 })).status).toBe(200);
    const booked = await publicRequest('2099-01-09T18:00', 'book');
    expect(booked.status, await booked.clone().text()).toBe(200);
    await expect(booked.json()).resolves.toMatchObject({ data: { starts_at: '2099-01-10T02:00:00.000Z' } });
    await expect(publicRequest('2099-01-09T20:00').then(r => r.json())).resolves.toMatchObject({
      data: { tables: [{ id: tableId }] },
    });
    expect((await save({ reservation_duration_minutes: 110, reservation_minimum_notice_minutes: 2880 })).status).toBe(200);
    await expect(publicRequest('2099-01-09T20:00').then(r => r.json())).resolves.toMatchObject({
      data: { tables: null },
    });
    const { rows: [clock] } = await db.query(`
      SELECT to_char((now() + interval '1 day') AT TIME ZONE 'America/Los_Angeles', 'YYYY-MM-DD"T"HH24:MI') AS starts_at
    `);
    expect((await publicRequest(clock.starts_at)).status).toBe(400);
    expect((await save({ reservation_timezone: 'Mars/Olympus' })).status).toBe(400);
    await expect(settings.GET(read('settings')).then(r => r.json())).resolves.toMatchObject({
      data: { reservation_timezone: 'America/Los_Angeles' },
    });
  });
});
