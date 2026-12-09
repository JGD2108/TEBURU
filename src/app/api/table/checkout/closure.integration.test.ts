import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { StaffSession } from '@/lib/auth';
import { POST as open } from '@/app/api/table/activate/route';
import { POST as scan } from '@/app/api/table/scan/route';
import { POST as join } from '@/app/api/table/join/route';
import { GET as guestSession } from '@/app/api/table/session/route';
import { POST as createOrder } from '@/app/api/order/create/route';
import { GET as kitchenQueue } from '@/app/api/kds/route';
import { POST as prepare } from '@/app/api/kds/update/route';
import { POST as deliver } from '@/app/api/orders/deliver/route';
import { POST as correct } from '@/app/api/orders/corrections/route';
import { POST as close } from './route';
import { POST as operate } from '@/app/api/table/operations/route';
import { GET as overview } from '@/app/api/admin/table-operations/route';
import { POST as requestSplit } from '@/app/api/table/bill-splits/route';
import { POST as spin } from '@/app/api/table/payer-roulette/route';
import { GET as listSplits, PATCH as updateSplit } from '@/app/api/bill-splits/route';
import { GET as history } from '@/app/api/history/route';
import { POST as reserve, PATCH as updateReservation, DELETE as cancelReservation } from '@/app/api/admin/reservations/route';

const databaseUrl = process.env.TEBURU_CLOSURE_TEST_DATABASE_URL;
const fixture = vi.hoisted(() => ({
  pool: null as Pool | null,
  actors: new Map<string, StaffSession>(),
}));
vi.mock('@/lib/db', () => ({
  getPoolClient: () => fixture.pool!.connect(),
  query: (sql: string, values?: unknown[]) => fixture.pool!.query(sql, values),
}));
vi.mock('@/lib/auth', () => ({
  isAuthorizationFailure: (value: unknown) => value instanceof Response,
  requireRole: (request: Request, ...roles: StaffSession['role'][]) => {
    const staff = fixture.actors.get(request.headers.get('x-test-staff') ?? '');
    return staff && roles.includes(staff.role) ? staff : new Response(null, { status: 403 });
  },
}));

function request(body: unknown, actor?: StaffSession, cookie?: string, method = 'POST') {
  const headers = new Headers({ 'content-type': 'application/json' });
  if (actor) headers.set('x-test-staff', actor.userId);
  if (cookie) headers.set('cookie', cookie);
  return new Request('http://localhost/api', { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
}

async function expectJson(response: Promise<Response>, status = 200) {
  const result = await response;
  const body = await result.json();
  expect(result.status, JSON.stringify(body)).toBe(status);
  return body;
}

describe.skipIf(!databaseUrl)('closing a visit in PostgreSQL', () => {
  const restaurantId = randomUUID();
  const menuId = randomUUID();
  const admin = actor('admin');
  const waiter = actor('waiter');
  const relief = actor('waiter');
  const cook = actor('kitchen');

  function actor(role: StaffSession['role']): StaffSession {
    return { userId: randomUUID(), name: role, role, restaurantId, isPlatformAdmin: false };
  }

  beforeAll(async () => {
    const url = new URL(databaseUrl!);
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) || !url.pathname.startsWith('/teburu_')) {
      throw new Error('Use a disposable local Teburu PostgreSQL database.');
    }
    fixture.pool = new Pool({ connectionString: databaseUrl, max: 8 });
    const suffix = restaurantId.slice(0, 8);
    await fixture.pool.query('INSERT INTO restaurants (id, name, slug) VALUES ($1, $2, $3)', [restaurantId, 'Cierre', `cierre-${suffix}`]);
    await fixture.pool.query("INSERT INTO restaurant_settings (restaurant_id, name) VALUES ($1, 'Cierre')", [restaurantId]);
    for (const staff of [admin, waiter, relief, cook]) {
      await fixture.pool.query('INSERT INTO staff (user_id, restaurant_id, name, role) VALUES ($1,$2,$3,$4)', [staff.userId, restaurantId, staff.name, staff.role]);
      fixture.actors.set(staff.userId, staff);
    }
    const { rows: [category] } = await fixture.pool.query(
      "INSERT INTO menu_categories (restaurant_id, name) VALUES ($1, 'Carta') RETURNING id", [restaurantId],
    );
    await fixture.pool.query(
      "INSERT INTO menu_items (id, restaurant_id, category_id, name, price) VALUES ($1,$2,$3,'Arroz',10)",
      [menuId, restaurantId, category.id],
    );
  });

  afterAll(() => fixture.pool?.end());

  async function createTables(...numbers: number[]) {
    const { rows } = await fixture.pool!.query(
      'INSERT INTO tables (restaurant_id, assigned_waiter_id, table_number) SELECT $1, $2, unnest($3::int[]) RETURNING id',
      [restaurantId, waiter.userId, numbers],
    );
    return rows.map(({ id }) => id as string);
  }

  async function newVisit(tableIds: string[]) {
    const visit = await expectJson(open(request({ table_ids: tableIds }, waiter)));
    const access = await join(request({ table_id: tableIds[0], code: visit.pin, name: 'Ana' }));
    expect(access.status).toBe(200);
    const cookie = access.headers.get('set-cookie')!.split(';')[0];
    return { table_id: tableIds[0], session_id: visit.session_id as string, cookie, pin: visit.pin };
  }

  const newOrder = (session_id: string, cookie: string, quantity: number) => createOrder(request({
    session_id, operation_id: randomUUID(), items: [{ menu_item_id: menuId, qty: quantity }],
  }, undefined, cookie));
  const ready = (sessionId: string) => kitchenQueue(request(undefined, cook, undefined, 'GET')).then((r) => r.json())
    .then(({ data }) => data.find((item: { session_id: string }) => item.session_id === sessionId));
  const getOverview = () => expectJson(overview(request(undefined, admin, undefined, 'GET')));
  const getGuestSession = (tableId: string, cookie: string, expectedSessionId?: string) => {
    const params = new URLSearchParams({ table_id: tableId });
    if (expectedSessionId) params.set('session_id', expectedSessionId);
    return guestSession(new Request('http://localhost/api?' + params, { headers: { cookie } }));
  };

  async function prepareVisit(sessionId: string) {
    const line = await ready(sessionId);
    const change = (version: number, status: 'preparing' | 'ready') => prepare(request({
      item_id: line.item_id, session_id: sessionId, version, operation_id: randomUUID(), status,
    }, cook));
    const started = await expectJson(change(line.version, 'preparing'));
    return expectJson(change(started.item.version, 'ready'));
  }

  it('keeps diner writes bound to the loaded visit and replays an identified order once', async () => {
    const [table_id] = await createTables(51);
    const earlier = await newVisit([table_id]);
    await expectJson(close(request({ table_id, session_id: earlier.session_id, operation_id: randomUUID() }, admin)));
    const current = await newVisit([table_id]);
    const stale = await getGuestSession(table_id, current.cookie, earlier.session_id);
    expect(stale.status).toBe(409);
    expect(stale.headers.has('set-cookie')).toBe(false);
    expect(await expectJson(getGuestSession(table_id, current.cookie))).toMatchObject({ session_id: current.session_id });
    const placed = { session_id: current.session_id, operation_id: randomUUID(), items: [{ menu_item_id: menuId, qty: 1 }] };
    const create = (body: typeof placed) => createOrder(request(body, undefined, current.cookie));

    await expectJson(create({ ...placed, session_id: earlier.session_id }), 409);
    const original = await expectJson(create(placed));
    expect(await expectJson(create(placed))).toEqual(original);
    await expectJson(create({ ...placed, items: [{ menu_item_id: menuId, qty: 2 }] }), 409);
    expect((await getOverview()).data.tables.find((table: { id: string }) => table.id === table_id).pending_order_count).toBe(1);
  });

  it('keeps bill and roulette writes in the loaded visit and recovers their original results', async () => {
    const [table_id] = await createTables(52);
    const earlier = await newVisit([table_id]);
    await expectJson(close(request({ table_id, session_id: earlier.session_id, operation_id: randomUUID() }, admin)));
    const current = await newVisit([table_id]);
    const split = { session_id: current.session_id, operation_id: randomUUID(), mode: 'own_items' };
    const sendSplit = (body: typeof split) => requestSplit(request(body, undefined, current.cookie));
    await expectJson(sendSplit({ ...split, session_id: earlier.session_id }), 409);
    const requested = await expectJson(sendSplit(split), 201);
    expect(await expectJson(sendSplit(split), 201)).toEqual(requested);
    await expectJson(sendSplit({ ...split, mode: 'equal' }), 409);

    const roulette = { session_id: current.session_id, operation_id: randomUUID(), participant_ids: [requested.data.participants[0].guestId] };
    const sendSpin = (body: typeof roulette) => spin(request(body, undefined, current.cookie));
    await expectJson(sendSpin({ ...roulette, session_id: earlier.session_id }), 409);
    const result = await expectJson(sendSpin(roulette), 201);
    expect(await expectJson(sendSpin(roulette), 201)).toEqual(result);
  });

  it('honors the displayed split state and replays a staff receipt after completion', async () => {
    const { session_id, cookie } = await newVisit(await createTables(53));
    const split = await expectJson(requestSplit(request({
      session_id, operation_id: randomUUID(), mode: 'equal',
    }, undefined, cookie)), 201);
    const draft = { id: split.data.id, session_id, assignment_revision: '0', expected_status: 'requested' };
    const complete = { ...draft, status: 'completed', operation_id: randomUUID() };
    const patch = (body: typeof complete) => updateSplit(request(body, waiter, undefined, 'PATCH'));

    const done = await expectJson(patch(complete));
    await expectJson(patch({ ...draft, status: 'acknowledged', operation_id: randomUUID() }), 409);
    expect(await expectJson(patch(complete))).toEqual(done);
    expect((await expectJson(listSplits(request(undefined, waiter, undefined, 'GET')))).data)
      .not.toEqual(expect.arrayContaining([expect.objectContaining({ id: draft.id })]));
  });

  it('rejects a normal closure presented by a waiter whose assignment changed away and back', async () => {
    const { table_id, session_id, cookie } = await newVisit(await createTables(54));
    const attempt = { table_id, session_id, operation_id: randomUUID(), assignment_revision: '0' };
    const assign = (waiter_id: string) => expectJson(operate(request({ action: 'assign', table_id, waiter_id }, admin)));
    await assign(relief.userId);
    await expectJson(close(request(attempt, waiter)), 403);
    await assign(waiter.userId);
    await expectJson(close(request(attempt, waiter)), 409);
    expect((await getGuestSession(table_id, cookie)).status).toBe(200);

    const revised = { ...attempt, assignment_revision: '2', operation_id: randomUUID() };
    const receipt = await expectJson(close(request(revised, waiter)));
    await newVisit([table_id]);
    expect(await expectJson(close(request(revised, waiter)))).toEqual(receipt);
  });

  it('replays deliveries and corrections only while the actor still has permission', async () => {
    const { table_id, session_id, cookie } = await newVisit(await createTables(56));
    const { order_id } = await expectJson(newOrder(session_id, cookie, 3));
    const { item } = await prepareVisit(session_id);
    const target = { order_id, order_item_id: item.id, session_id, assignment_revision: '0', quantity: 1 };
    const first = { ...target, version: item.version, operation_id: randomUUID() };
    const confirmed = await expectJson(deliver(request(first, waiter)));
    const correction = {
      ...target, kind: 'delivery', version: confirmed.item.version, operation_id: randomUUID(),
      delivery_event_id: confirmed.delivery.id, reason: 'Devolución de una unidad',
    };
    const corrected = await expectJson(correct(request(correction, waiter)));
    const second = { ...target, version: corrected.item.version, operation_id: randomUUID() };
    const adminDelivery = await expectJson(deliver(request(second, admin)));

    const assign = (waiter_id: string) => expectJson(operate(request({ action: 'assign', table_id, waiter_id }, admin)));
    await assign(relief.userId);
    expect(await expectJson(deliver(request(second, admin)))).toEqual(adminDelivery);
    await expectJson(deliver(request({ ...second, operation_id: randomUUID() }, admin)), 409);
    await expectJson(deliver(request(first, waiter)), 403);
    await expectJson(correct(request(correction, waiter)), 403);

    await assign(waiter.userId);
    expect(await expectJson(correct(request(correction, waiter)))).toEqual(corrected);
  });

  it('projects only legacy approved items as resolved by exception and preserves what was served and billed', async () => {
    const { table_id, session_id, cookie } = await newVisit(await createTables(55));
    const placed = await expectJson(createOrder(request({
      session_id, operation_id: randomUUID(),
      items: [{ menu_item_id: menuId, qty: 2, notes: 'Pendiente' }, { menu_item_id: menuId, qty: 1, notes: 'Servido' }],
    }, undefined, cookie)));
    // Older forced closures set the same delivery fields as real service, then recorded the approved IDs.
    const db = fixture.pool!;
    await db.query("UPDATE sessions SET status = 'closed', ended_at = now(), use_legacy_history_amount = true WHERE id = $1", [session_id]);
    const { rows } = await db.query<{ id: string; notes: string }>(
      `UPDATE order_items SET ready_quantity = quantity, served_quantity = quantity, delivered_at = now()
       WHERE order_id = $1 RETURNING id, notes`, [placed.order_id],
    );
    const approved = rows.find((row) => row.notes === 'Pendiente')!;
    await db.query(
      `INSERT INTO table_operation_events (restaurant_id, session_id, operation, result, table_ids, reason, metadata)
       VALUES ($1,$2,'force_close','success',ARRAY[$3::uuid],'Cierre legado',jsonb_build_object('approved_order_item_ids',jsonb_build_array($4::text)))`,
      [restaurantId, session_id, table_id, approved.id],
    );

    const pending = { order_item_id: approved.id, item_name: 'Arroz', pending_quantity: 2 };
    const recorded = (await expectJson(history(request(undefined, admin, undefined, 'GET')))).data
      .find((visit: { session_id: string }) => visit.session_id === session_id);
    expect(recorded).toMatchObject({
      total_spent: '30.00',
      orders_detail: [{ items: expect.arrayContaining([
        expect.objectContaining({ quantity: 2, consumed_quantity: 2, served_quantity: 0 }),
        expect.objectContaining({ quantity: 1, consumed_quantity: 1, served_quantity: 1 }),
      ]) }],
      closure: { reason: 'Cierre legado', pending_items: [pending] },
    });
    expect((await getOverview()).data.audit_events).toEqual(expect.arrayContaining([
      expect.objectContaining({ action: 'force_close', reason: 'Cierre legado', pending_items: [pending] }),
    ]));
  });

  it('rejects stale approval and preserves the bill, archive, and receipt across reuse', async () => {
    const tables = await createTables(11, 12);
    const visit = await newVisit(tables);
    const { table_id, session_id, cookie } = visit;
    const { order_id } = await expectJson(newOrder(session_id, cookie, 3));
    const split = await expectJson(requestSplit(request({ session_id, operation_id: randomUUID(), mode: 'own_items' }, undefined, cookie)), 201);
    expect(split.data.total).toBe(30);
    const splitTarget = { id: split.data.id, session_id, assignment_revision: '0' };
    await expectJson(updateSplit(request({
      ...splitTarget, expected_status: 'requested', status: 'acknowledged', operation_id: randomUUID(),
    }, waiter, undefined, 'PATCH')));
    const prepared = await prepareVisit(session_id);
    const itemId = prepared.item.id;
    const serve = (version: number) => deliver(request({
      order_id, order_item_id: itemId, session_id, version, assignment_revision: '0', quantity: 1, operation_id: randomUUID(),
    }, waiter));
    const firstDelivery = await expectJson(serve(prepared.item.version));

    const attempt = { table_id, session_id, assignment_revision: '0', operation_id: randomUUID() };
    const blocked = await expectJson(close(request(attempt, waiter)), 409);
    expect(blocked.closures[0]).toMatchObject({
      session_id, table_numbers: [11, 12], pending_items: [{ item_name: 'Arroz', pending_quantity: 2 }],
    });
    const overviewBefore = (await getOverview()).data.tables.find((table: { id: string }) => table.id === table_id);
    expect(overviewBefore).toMatchObject({
      pending_revision: blocked.closures[0].pending_revision,
      pending_items: blocked.closures[0].pending_items,
      group_table_numbers: [11, 12],
    });
    const approval = {
      ...attempt, action: 'force_close', reason: 'Fin del servicio', pending_revision: overviewBefore.pending_revision,
    };
    await expectJson(operate(request(approval, waiter)), 403);
    await expectJson(operate(request({ ...approval, reason: ' ' }, admin)), 400);
    const secondDelivery = await expectJson(serve(firstDelivery.item.version));
    const stale = await expectJson(operate(request(approval, admin)), 409);
    expect(stale).toMatchObject({
      code: 'FORCE_CLOSE_APPROVAL_REQUIRED', pending_items: [{ item_name: 'Arroz', pending_quantity: 1 }],
    });
    await expectJson(correct(request({
      kind: 'delivery', session_id, order_id, order_item_id: itemId, assignment_revision: '0',
      version: secondDelivery.item.version, quantity: 1, operation_id: randomUUID(),
      reason: 'La segunda unidad se devolvió', delivery_event_id: secondDelivery.delivery.id,
    }, waiter)));
    const restoredBalance = await expectJson(operate(request(approval, admin)), 409);
    expect(restoredBalance).toMatchObject({
      code: 'FORCE_CLOSE_APPROVAL_REQUIRED', pending_items: blocked.pending_items,
    });
    expect(restoredBalance.closures[0].pending_revision).not.toBe(approval.pending_revision);
    const revisedApproval = {
      ...approval, operation_id: randomUUID(), pending_revision: restoredBalance.closures[0].pending_revision,
    };
    const settled = await expectJson(operate(request(revisedApproval, admin)));
    expect(settled.data[0]).toMatchObject({
      session_id, table_numbers: [11, 12], force_closed: true, reason: 'Fin del servicio',
      pending_items: [{ item_name: 'Arroz', pending_quantity: 2 }],
    });

    expect((await getGuestSession(table_id, cookie)).status).toBe(401);
    expect((await join(request({ table_id, code: visit.pin, name: 'Ana' }))).status).toBe(403);
    await expectJson(updateSplit(request({
      ...splitTarget, expected_status: 'acknowledged', status: 'completed', operation_id: randomUUID(),
    }, waiter, undefined, 'PATCH')), 404);
    const outstanding = await expectJson(listSplits(request(undefined, waiter, undefined, 'GET')));
    expect(outstanding.data).not.toEqual(expect.arrayContaining([expect.objectContaining({ id: split.data.id })]));
    expect(await ready(session_id)).toBeUndefined();
    const after = await getOverview();
    expect(after.data.tables.filter((table: { id: string }) => tables.includes(table.id))).toEqual([
      expect.objectContaining({ status: 'available', current_session_id: null }),
      expect.objectContaining({ status: 'available', current_session_id: null }),
    ]);
    expect(after.data.audit_events).toEqual(expect.arrayContaining([
      expect.objectContaining({ action: 'force_close', reason: 'Fin del servicio', pending_items: settled.data[0].pending_items }),
    ]));
    const recorded = await expectJson(history(request(undefined, admin, undefined, 'GET')));
    expect(recorded.data.find((visit: { session_id: string }) => visit.session_id === session_id)).toMatchObject({
      total_spent: '30.00',
      orders_detail: [{ items: [{
        quantity: 3, consumed_quantity: 3, served_quantity: 1, cancelled_quantity: 0,
        events: expect.arrayContaining([
          expect.objectContaining({ type: 'item_delivered', quantity: 1 }),
          expect.objectContaining({ type: 'item_delivery_corrected', quantity: 1 }),
        ]),
      }] }],
      closure: { reason: 'Fin del servicio', pending_items: settled.data[0].pending_items },
    });

    const nextVisit = await newVisit(tables);
    expect(nextVisit.session_id).not.toBe(session_id);
    expect(await expectJson(operate(request(revisedApproval, admin)))).toEqual(settled);
    await expectJson(operate(request({ ...revisedApproval, reason: 'Otro motivo' }, admin)), 409);
    await expectJson(close(request({ ...attempt, operation_id: randomUUID() }, waiter)), 409);
    expect((await getGuestSession(table_id, nextVisit.cookie)).status).toBe(200);
  });

  it('serializes concurrent closure, ordering and splitting', async () => {
    const visit = await newVisit(await createTables(21));
    const { table_id, session_id, cookie } = visit;
    const attempt = { table_id, session_id, assignment_revision: '0', operation_id: randomUUID() };
    const [sale, split, closure] = await Promise.all([
      newOrder(session_id, cookie, 1),
      requestSplit(request({ session_id, operation_id: randomUUID(), mode: 'equal' }, undefined, cookie)),
      close(request(attempt, waiter)),
    ]);
    expect([200, 409, 401]).toContain(sale.status);
    expect([201, 409, 401]).toContain(split.status);
    if (sale.status === 200) {
      expect(closure.status).toBe(409);
      expect((await closure.json()).pending_items).toMatchObject([{ item_name: 'Arroz', pending_quantity: 1 }]);
    } else {
      expect(closure.status).toBe(200);
      const receipt = await closure.json();
      const nextVisit = await newVisit([table_id]);
      expect(await expectJson(close(request(attempt, waiter)))).toEqual(receipt);
      expect((await getGuestSession(table_id, nextVisit.cookie)).status).toBe(200);
      if (split.status === 201) {
        const created = await split.json();
        const remaining = await expectJson(listSplits(request(undefined, waiter, undefined, 'GET')));
        expect(remaining.data).not.toEqual(expect.arrayContaining([expect.objectContaining({ id: created.data.id })]));
      }
    }
  });

  it('shares the finishing delivery with an atomic batch closure', async () => {
    const first = await newVisit(await createTables(41));
    const second = await newVisit(await createTables(42));
    const { order_id } = await expectJson(newOrder(second.session_id, second.cookie, 1));
    const { item } = await prepareVisit(second.session_id);
    const attempt = {
      action: 'close', operation_id: randomUUID(), closure_targets: [first, second].map((visit) => ({
        session_id: visit.session_id, table_ids: [visit.table_id],
      })),
    };
    const [served, closure] = await Promise.all([
      deliver(request({
        session_id: second.session_id, order_id, order_item_id: item.id, assignment_revision: '0',
        version: item.version, quantity: 1, operation_id: randomUUID(),
      }, waiter)),
      operate(request(attempt, admin)),
    ]);
    expect(served.status).toBe(200);
    if (closure.status === 409) {
      expect(await closure.json()).toMatchObject({
        code: 'PENDING_ITEMS', pending_items: [{ item_name: 'Arroz', pending_quantity: 1 }],
      });
      expect((await getGuestSession(first.table_id, first.cookie)).status).toBe(200);
    } else {
      expect(closure.status).toBe(200);
    }
    const done = await expectJson(operate(request(attempt, admin)));
    expect(done.data).toHaveLength(2);
    expect((await getGuestSession(first.table_id, first.cookie)).status).toBe(401);
    expect((await getGuestSession(second.table_id, second.cookie)).status).toBe(401);
  });

  it('keeps reservation cancellation separate and validates checkout for reservation visits', async () => {
    const [table_id, companion] = await createTables(31, 32);
    const walkIn = await newVisit([table_id]);
    const reserveGroup = (minutesUntilStart: number) => reserve(request({
      table_ids: [table_id, companion], customer_name: 'Ana', customer_contact: '3001234567', party_size: 2,
      starts_at: new Date(Date.now() + minutesUntilStart * 60_000).toISOString(),
      ends_at: new Date(Date.now() + (minutesUntilStart + 60) * 60_000).toISOString(),
    }, admin));
    const reservation = (await expectJson(reserveGroup(120))).data;
    const scanGroup = (code: string) => scan(request({ table_id, reservation_code: code, name: 'Ana' }));
    await expectJson(cancelReservation(request({ id: reservation.id }, admin, undefined, 'DELETE')));
    await expectJson(scanGroup(reservation.access_code), 403);
    expect((await getGuestSession(table_id, walkIn.cookie)).status).toBe(200);
    await expectJson(close(request({ table_id, session_id: walkIn.session_id, assignment_revision: '0', operation_id: randomUUID() }, waiter)));

    const { data: booked } = await expectJson(reserveGroup(2));
    const arrival = await scanGroup(booked.access_code);
    expect(arrival.status).toBe(200);
    expect(arrival.headers.get('set-cookie')).toBeNull();
    expect((await arrival.json()).data).toEqual({ reservation_id: booked.id, arrived: true });
    const { data: { session_id, session_access_code } } = await expectJson(updateReservation(request({ id: booked.id, action: 'seat' }, waiter, undefined, 'PATCH')));
    expect(session_access_code).not.toBe(booked.access_code);
    const access = await join(request({ table_id, code: session_access_code, name: 'Ana' }));
    expect(access.status).toBe(200);
    const cookie = access.headers.get('set-cookie')!.split(';')[0];
    await expectJson(newOrder(session_id, cookie, 1));
    const attempt = { table_id, session_id, assignment_revision: '0', operation_id: randomUUID() };
    const pending = await expectJson(close(request(attempt, waiter)), 409);
    expect(pending.closures[0]).toMatchObject({
      table_numbers: [31, 32], pending_items: [{ item_name: 'Arroz', pending_quantity: 1 }],
    });
    await expectJson(operate(request({
      ...attempt, action: 'force_close', pending_revision: pending.closures[0].pending_revision, reason: 'Fin del servicio',
    }, admin)));
    expect((await getGuestSession(companion, cookie)).status).toBe(401);
    const { rows: [closed] } = await fixture.pool!.query(`
      SELECT s.session_credential_hash, s.session_credential_revoked_at, r.status
      FROM sessions s CROSS JOIN table_reservations r WHERE s.id = $1 AND r.id = $2`, [session_id, booked.id],
    );
    expect(closed).toMatchObject({ session_credential_hash: null, session_credential_revoked_at: expect.any(Date), status: 'completed' });
    expect((await newVisit([table_id, companion])).session_id).not.toBe(session_id);
  });

  it('admits waiting guests only after staff add seats to their original reservation session', async () => {
    const [table_id, companion] = await createTables(33, 34);
    const { data: reservation } = await expectJson(reserve(request({
      table_ids: [table_id], customer_name: 'María', customer_contact: '3001234567', party_size: 2,
      starts_at: new Date(Date.now() + 2 * 60_000).toISOString(),
      ends_at: new Date(Date.now() + 60 * 60_000).toISOString(),
    }, admin)));
    const update = (action: Record<string, unknown>) =>
      updateReservation(request({ id: reservation.id, ...action }, waiter, undefined, 'PATCH'));
    await expectJson(update({ action: 'arrive' }));
    await expectJson(update({ action: 'resize_party', party_size: 3 }));
    await expectJson(update({ action: 'seat' }), 409);
    const { data: opened } = await expectJson(update({ action: 'seat', table_ids: [table_id], initially_seated: 2 }));
    const joinParty = (tableId: string, name: string) => join(request({ table_id: tableId, code: opened.session_access_code, name }));
    const arrivals = await Promise.all(['Ada', 'Luis', 'María'].map(name => joinParty(table_id, name)));
    expect(arrivals.map(response => response.status).sort()).toEqual([200, 200, 409]);
    const seatedGuest = arrivals.find(response => response.status === 200)!;
    const seatedCookie = seatedGuest.headers.get('set-cookie')!.split(';')[0];
    await expectJson(newOrder(opened.session_id, seatedCookie, 1));
    await expectJson(update({ action: 'resize_party', party_size: 4 }));
    const partial = (await getOverview()).data.reservations.find((item: { id: string }) => item.id === reservation.id);
    expect(partial).toMatchObject({ active_waiting_count: 2, table_numbers: [33] });

    const unrelated = await newVisit([companion]);
    await expectJson(update({ action: 'add_session_tables', table_ids: [companion] }), 409);
    expect((await getGuestSession(companion, unrelated.cookie)).status).toBe(200);
    await expectJson(close(request({ table_id: companion, session_id: unrelated.session_id, operation_id: randomUUID() }, admin)));
    const { data: expanded } = await expectJson(update({ action: 'add_session_tables', table_ids: [companion] }));
    expect(expanded).toMatchObject({ session_id: opened.session_id, table_numbers: [33, 34], seated_count: 4, waiting_count: 0 });
    const nextGuest = await joinParty(companion, 'Sofía');
    expect(nextGuest.status).toBe(200);
    const cookie = nextGuest.headers.get('set-cookie')!.split(';')[0];
    expect(await expectJson(getGuestSession(companion, cookie))).toMatchObject({ session_id: opened.session_id });
    const { data: overviewWithAttachment } = await getOverview();
    expect(overviewWithAttachment.reservations.find((item: { id: string }) => item.id === reservation.id))
      .toMatchObject({ active_waiting_count: 0, table_numbers: [33, 34] });
    expect(overviewWithAttachment.audit_events).toContainEqual(expect.objectContaining({ action: 'Mesas añadidas a la sesión', actor_name: 'waiter' }));
  });
});
