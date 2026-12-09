import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const staff = vi.hoisted(() => ({ role: 'admin', userId: '', restaurantId: '' }));
vi.mock('@/lib/auth', () => ({
  requireRole: async () => staff,
  isAuthorizationFailure: (value: unknown) => value instanceof Response,
}));

const url = process.env.RESERVATION_LIFECYCLE_TEST_DATABASE_URL;

describe.skipIf(!url)('live reservation conflicts against PostgreSQL', () => {
  let db: typeof import('./db');
  let overview: typeof import('@/app/api/admin/table-operations/route');
  let reservationApi: typeof import('@/app/api/admin/reservations/route');
  let settingsApi: typeof import('@/app/api/admin/settings/route');
  let tableApi: typeof import('@/app/api/admin/table-operations/actions/route');
  let settingsId: string;
  let adminId: string;
  let waiterId: string;
  let otherWaiterId: string;
  let tableIds: string[];
  const clock = new Date();
  const minute = (offset: number) => new Date(clock.valueOf() + offset * 60_000).toISOString();

  beforeAll(async () => {
    vi.stubEnv('DATABASE_URL', url);
    db = await import('./db');
    overview = await import('@/app/api/admin/table-operations/route');
    reservationApi = await import('@/app/api/admin/reservations/route');
    settingsApi = await import('@/app/api/admin/settings/route');
    tableApi = await import('@/app/api/admin/table-operations/actions/route');
  });

  beforeEach(async () => {
    staff.role = 'admin';
    staff.restaurantId = randomUUID();
    adminId = staff.userId = randomUUID();
    waiterId = randomUUID();
    otherWaiterId = randomUUID();
    tableIds = [randomUUID(), randomUUID(), randomUUID()];
    await db.query("INSERT INTO restaurants (id, name, slug) VALUES ($1, 'Conflicts', $1::uuid::text)", [staff.restaurantId]);
    await db.query("INSERT INTO staff (user_id, restaurant_id, role, name) VALUES ($1,$4,'admin','Ada'), ($2,$4,'waiter','Max'), ($3,$4,'waiter','Eva')",
      [adminId, waiterId, otherWaiterId, staff.restaurantId]);
    await db.query("INSERT INTO tables (id, restaurant_id, table_number, assigned_waiter_id) VALUES ($1,$4,1,$5), ($2,$4,2,$6), ($3,$4,3,$5)",
      [...tableIds, staff.restaurantId, waiterId, otherWaiterId]);
    const { rows: [row] } = await db.query("INSERT INTO restaurant_settings (restaurant_id, name) VALUES ($1,'Conflicts') RETURNING id", [staff.restaurantId]);
    settingsId = row.id;
  });

  afterEach(async () => {
    await db.query('DELETE FROM table_reservations WHERE restaurant_id = $1', [staff.restaurantId]);
    await db.query('DELETE FROM sessions WHERE restaurant_id = $1', [staff.restaurantId]);
    await db.query('DELETE FROM restaurants WHERE id = $1', [staff.restaurantId]);
  });

  afterAll(async () => {
    await db?.default.end();
    vi.unstubAllEnvs();
  });

  async function booking(name: string, starts: number, ends: number, tables: string[], status = 'confirmed', usesDefault = false) {
    const id = randomUUID();
    await db.query(`
      INSERT INTO table_reservations (id, restaurant_id, customer_name, party_size, starts_at, ends_at, status, uses_default_duration)
      VALUES ($1,$2,$3,2,$4,$5,$6,$7)`, [id, staff.restaurantId, name, minute(starts), minute(ends), status, usesDefault]);
    await db.query('INSERT INTO reservation_tables SELECT $1, unnest($2::uuid[])', [id, tables]);
    return id;
  }

  async function session(reservationId: string | null, starts: number, tables: string[], operation = 'open') {
    const id = randomUUID();
    await db.query('INSERT INTO sessions (id, restaurant_id, table_id, code, started_at) VALUES ($1,$2,$3,$4,$5)',
      [id, staff.restaurantId, tables[0], id.slice(0, 8), minute(starts)]);
    await db.query("UPDATE tables SET status = 'occupied', current_session_id = $1 WHERE id = ANY($2::uuid[])", [id, tables]);
    await db.query('INSERT INTO session_tables SELECT $1, id, id = $3 FROM unnest($2::uuid[]) id', [id, tables, tables[0]]);
    await db.query(`
      INSERT INTO table_operation_events (restaurant_id, operation, session_id, reservation_id, table_ids)
      VALUES ($1,$2,$3,$4,$5)`, [staff.restaurantId, operation, id, reservationId, tables]);
    return id;
  }

  async function agenda() {
    const response = await overview.GET(new Request('http://localhost/api/admin/table-operations'));
    expect(response.status, await response.clone().text()).toBe(200);
    const { data } = await response.json();
    return new Map<string, Record<string, unknown>>(data.reservations.map((row: { id: string }) => [row.id, row]));
  }

  async function publicBooking(body: Record<string, unknown>) {
    const api = await import('@/app/api/reservations/route');
    return api.POST(new Request('http://localhost/api/reservations', {
      method: 'POST', body: JSON.stringify({ slug: staff.restaurantId, party_size: 2, ...body }),
    }));
  }

  function write(path: string, body: unknown, method = 'PATCH') {
    return new Request('http://localhost/api/admin/' + path, { method, body: JSON.stringify(body) });
  }

  it('protects the planned end for an early start and uses a strict overlap boundary', async () => {
    const origin = await booking('Early group', -5, 40, [tableIds[0]], 'arrived');
    await session(origin, -10, [tableIds[0]], 'reservation_arrived');
    const later = await booking('Later group', 54, 100, [tableIds[0]]);
    const adjacent = await booking('Adjacent group', 55, 100, [tableIds[0]]);
    const otherTable = await booking('Other table', 54, 100, [tableIds[2]]);
    const result = await agenda();
    expect(result.get(later)).toMatchObject({ status: 'confirmed', table_numbers: [1], reservation_conflicts: [{
      kind: 'projected_session', table_numbers: [1], source_reservation: { id: origin, customer_name: 'Early group' },
      projected_until: minute(40),
    }] });
    for (const id of [origin, adjacent, otherTable]) expect(result.get(id)).toMatchObject({ reservation_conflicts: [] });
  });

  it('projects from a late opening, using current defaults and keeping custom lengths', async () => {
    const defaultGroup = await booking('Default group', -45, 45, [tableIds[0]], 'arrived', true);
    const customGroup = await booking('Custom group', -45, 0, [tableIds[1]], 'arrived');
    await session(defaultGroup, -10, [tableIds[0]]);
    await session(customGroup, -10, [tableIds[1]]);
    const defaultNext = await booking('After default', 70, 160, [tableIds[0]]);
    const customNext = await booking('After custom', 49, 140, [tableIds[1]]);
    const before = await agenda();
    expect(before.get(defaultNext)).toMatchObject({ reservation_conflicts: [{ projected_until: minute(80) }] });
    expect(before.get(customNext)).toMatchObject({ reservation_conflicts: [{ projected_until: minute(35) }] });
    const saved = await settingsApi.PATCH(write('settings', {
      id: settingsId, name: 'Conflicts', reservation_early_open_minutes: 15,
      reservation_no_show_minutes: 30, reservation_duration_minutes: 50,
    }));
    expect(saved.status, await saved.clone().text()).toBe(200);
    const after = await agenda();
    expect(after.get(defaultNext)).toMatchObject({ reservation_conflicts: [] });
    expect(after.get(customNext)).toMatchObject({ reservation_conflicts: [{ projected_until: minute(35) }] });
  });

  it('checks an active visit at the window and its projection in public and staff booking', async () => {
    await db.query("UPDATE restaurant_settings SET reservation_timezone = 'UTC' WHERE id = $1", [settingsId]);
    await db.query("UPDATE tables SET capacity = CASE WHEN id = $1 THEN 9 ELSE 1 END WHERE restaurant_id = $2", [tableIds[0], staff.restaurantId]);
    await session(null, -25, [tableIds[0]], 'qr_open');
    const local = (offset: number) => minute(offset).slice(0, 16);
    const setup = { party_size: 7, customer_name: 'Booking group', customer_contact: '5555', table_ids: [tableIds[0]] };

    const projected = await publicBooking({ ...setup, action: 'preview', starts_at: local(45) });
    expect(projected.status, await projected.clone().text()).toBe(200);
    const { data: proposal } = await projected.json();
    expect(proposal.tables).toBeNull();
    expect(proposal.alternatives.length).toBeGreaterThan(0);
    const rejected = await publicBooking({ ...setup, action: 'book', starts_at: local(45) });
    expect(rejected.status).toBe(409);
    const staffRejected = await reservationApi.POST(write('reservations', { ...setup, starts_at: local(45) }, 'POST'));
    expect(staffRejected.status, await staffRejected.clone().text()).toBe(409);

    const booked = await publicBooking({ ...setup, action: 'book', starts_at: local(120) });
    expect(booked.status, await booked.clone().text()).toBe(200);
    const { data } = await booked.json();
    const changed = await publicBooking({ ...setup, action: 'change', token: data.management_token, starts_at: local(45) });
    expect(changed.status).toBe(409);
    const staffChanged = await reservationApi.POST(write('reservations', { ...setup, id: data.id, starts_at: local(45) }, 'POST'));
    expect(staffChanged.status, await staffChanged.clone().text()).toBe(409);
    await expect((await publicBooking({ action: 'view', token: data.management_token })).json())
      .resolves.toMatchObject({ data: { starts_at: local(120) } });
    expect((await publicBooking({ action: 'cancel', token: data.management_token })).status).toBe(200);

    await db.query("UPDATE sessions SET started_at = $1 WHERE restaurant_id = $2", [minute(-150), staff.restaurantId]);
    const immediate = await publicBooking({ ...setup, action: 'preview', starts_at: local(5) });
    await expect(immediate.json()).resolves.toMatchObject({ data: { tables: null } });
    const future = await publicBooking({ ...setup, action: 'preview', starts_at: local(25) });
    await expect(future.json()).resolves.toMatchObject({ data: { tables: [{ id: tableIds[0] }] } });
  });

  it('scopes waiter booking and reassignment to their tables and returns only staff action fields', async () => {
    const input = { customer_name: 'Grupo', customer_contact: '123', party_size: 2, starts_at: minute(300) };
    const writeBooking = (body: Record<string, unknown>) => reservationApi.POST(write('reservations', { ...input, ...body }, 'POST'));
    staff.role = 'waiter';
    staff.userId = waiterId;
    expect((await writeBooking({ table_ids: [tableIds[1]] })).status).toBe(403);
    const created = await writeBooking({ table_ids: [tableIds[0]], status: 'pending' });
    expect(created.status, await created.clone().text()).toBe(200);
    const { data: { id } } = await created.json();
    expect((await writeBooking({ id, table_ids: [tableIds[1]] })).status).toBe(403);
    const moved = await writeBooking({ id, table_ids: [tableIds[2]] });
    expect(moved.status, await moved.clone().text()).toBe(200);
    expect((await agenda()).get(id)).toMatchObject({ table_numbers: [3], status: 'pending' });

    const other = await booking('Otro grupo', 300, 390, [tableIds[1]], 'pending');
    expect((await writeBooking({ id: other, table_ids: [tableIds[0]] })).status).toBe(403);
    await db.query("UPDATE table_reservations SET management_token_hash = $1 WHERE id = $2", ['f'.repeat(64), id]);
    const confirmation = await reservationApi.PATCH(write('reservations', { id, action: 'confirm' }));
    expect(confirmation.status, await confirmation.clone().text()).toBe(200);
    const { data: confirmed } = await confirmation.json();
    expect(confirmed).toMatchObject({ id, status: 'confirmed' });
    expect(confirmed).not.toHaveProperty('management_token_hash');
  });

  it('rejects invalid calendar dates and daylight-saving gaps and repeats in all booking writes', async () => {
    await db.query("UPDATE restaurant_settings SET reservation_timezone = 'America/New_York' WHERE id = $1", [settingsId]);
    await db.query("UPDATE tables SET capacity = CASE WHEN id = $1 THEN 2 ELSE 1 END WHERE restaurant_id = $2", [tableIds[0], staff.restaurantId]);
    const payload = { customer_name: 'Grupo', customer_contact: '123', table_ids: [tableIds[0]] };
    const booked = await publicBooking({ ...payload, action: 'book', starts_at: '2099-01-02T10:00' });
    expect(booked.status, await booked.clone().text()).toBe(200);
    const { data: { management_token: token } } = await booked.json();
    for (const starts_at of ['2099-02-30T10:00', '2099-03-08T02:30', '2099-11-01T01:30']) {
      for (const action of ['preview', 'book', 'change']) {
        const response = await publicBooking({ ...payload, action, starts_at, token });
        expect(response.status, await response.clone().text()).toBe(400);
      }
      const response = await reservationApi.POST(write('reservations', { ...payload, party_size: 2, starts_at }, 'POST'));
      expect(response.status, await response.clone().text()).toBe(400);
    }
  });

  it('keeps an overdue session active until explicit close and keeps waits visible until withdrawal', async () => {
    const origin = await booking('Long service', -120, -75, [tableIds[2]], 'arrived');
    const currentSession = await session(origin, -100, [tableIds[2], tableIds[0]]);
    const waiting = await booking('Earlier wait', -1550, -1500, [tableIds[0], tableIds[1]], 'arrived');
    await db.query('UPDATE table_reservations SET waiting_since = $1 WHERE id = $2', [minute(-1549), waiting]);
    const later = await booking('Ready for a table', -3, 42, [tableIds[0]], 'arrived');
    const cancelled = await booking('Inactive group', -1, 43, [tableIds[0]], 'completed');

    const current = await agenda();
    expect(current.get(waiting)).toMatchObject({ status: 'arrived', waiting_since: minute(-1549) });
    expect(current.get(origin)).toMatchObject({ status: 'arrived', session_opened: true, reservation_conflicts: [] });
    expect(current.get(cancelled)).toMatchObject({ reservation_conflicts: [] });
    expect(current.get(later)).toMatchObject({ waiting_conflict: true, reservation_conflicts: [
      { kind: 'earlier_wait', table_numbers: [1], source_reservation: { id: waiting, customer_name: 'Earlier wait' } },
      { kind: 'occupied_at_window', table_numbers: [1], source_reservation: { id: origin, customer_name: 'Long service' }, projected_until: null },
    ] });
    const attempt = await reservationApi.PATCH(write('reservations', { id: later, action: 'seat', accept_waiting_conflict: true }));
    expect(attempt.status).toBe(409);
    await expect(attempt.json()).resolves.toMatchObject({ code: 'TABLE_UNAVAILABLE' });
    expect(await agenda()).toEqual(current);

    staff.role = 'waiter';
    staff.userId = waiterId;
    const scoped = await agenda();
    expect(scoped.has(waiting)).toBe(false);
    expect(scoped.get(later)).toMatchObject({ reservation_conflicts: [
      { kind: 'earlier_wait', table_numbers: [1], source_reservation: null },
      { kind: 'occupied_at_window', table_numbers: [1], source_reservation: { id: origin, customer_name: 'Long service' } },
    ] });
    await db.query('UPDATE tables SET assigned_waiter_id = $1 WHERE id = $2', [otherWaiterId, tableIds[2]]);
    const redactedSession = (await agenda()).get(later);
    expect(redactedSession).toMatchObject({ reservation_conflicts: [
      { kind: 'earlier_wait', table_numbers: [1], source_reservation: null },
      { kind: 'occupied_at_window', table_numbers: [1], source_reservation: null },
    ] });
    staff.userId = otherWaiterId;
    expect((await agenda()).has(later)).toBe(false);

    staff.role = 'admin';
    staff.userId = adminId;
    const closed = await tableApi.POST(write('table-operations/actions', {
      action: 'close', operation_id: randomUUID(), session_id: currentSession, table_ids: [tableIds[0], tableIds[2]],
    }, 'POST'));
    expect(closed.status, await closed.clone().text()).toBe(200);
    expect((await agenda()).get(later)).toMatchObject({
      status: 'arrived', table_numbers: [1], reservation_conflicts: [{ kind: 'earlier_wait' }],
    });
    const withdrawn = await reservationApi.PATCH(write('reservations', { id: waiting, action: 'withdraw' }));
    expect(withdrawn.status, await withdrawn.clone().text()).toBe(200);
    expect((await agenda()).get(later)).toMatchObject({
      status: 'arrived', table_numbers: [1], waiting_conflict: false, reservation_conflicts: [],
    });
  });
});
