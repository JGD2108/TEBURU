import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    auth: { getUser: async (token: string) => ({ data: { user: { id: token } }, error: null }) },
  }),
}));

const { clock } = vi.hoisted(() => ({ clock: { time: null as Date | null } }));
vi.mock('@/lib/service-wait-clock', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/service-wait-clock')>();
  return { readServiceWaitClock: async (database: Parameters<typeof actual.readServiceWaitClock>[0]) =>
    clock.time ?? actual.readServiceWaitClock(database) };
});
vi.mock('@/lib/ready-item-alerts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/ready-item-alerts')>();
  return { ...actual, projectReadyAlerts: (tables: Parameters<typeof actual.projectReadyAlerts>[0], observedAt: Date) =>
    actual.projectReadyAlerts(tables, clock.time ?? observedAt) };
});

const database = process.env.SERVICE_COURSES_TEST_DATABASE_URL;

describe.skipIf(!database)('Service courses against PostgreSQL', () => {
  let db: typeof import('@/lib/db');
  let menu: typeof import('../admin/menu/route');
  let courses: typeof import('../admin/menu/service-courses/route');
  let order: typeof import('../order/create/route');
  let salon: typeof import('../salon/route');
  let delivery: typeof import('./deliver/route');
  let mode: typeof import('./delivery-mode/route');
  let correction: typeof import('./corrections/route');
  let kitchen: typeof import('../kds/update/route');
  let kitchenBulk: typeof import('../kds/bulk/route');
  let settings: typeof import('../admin/settings/route');
  let tables: typeof import('../admin/tables/route');

  beforeAll(async () => {
    if (!database || !/^postgresql:\/\/postgres@127\.0\.0\.1:\d+\/teburu_[a-z0-9_]+$/.test(database)) {
      throw new Error('Use a disposable local PostgreSQL database for these tests');
    }
    vi.stubEnv('DATABASE_URL', database);
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://localhost');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'local-token');
    db = await import('@/lib/db');
    menu = await import('../admin/menu/route');
    courses = await import('../admin/menu/service-courses/route');
    mode = await import('./delivery-mode/route');
    order = await import('../order/create/route');
    salon = await import('../salon/route');
    delivery = await import('./deliver/route');
    correction = await import('./corrections/route');
    kitchen = await import('../kds/update/route');
    kitchenBulk = await import('../kds/bulk/route');
    settings = await import('../admin/settings/route');
    tables = await import('../admin/tables/route');
  });

  afterAll(async () => {
    await db?.default.end();
    vi.unstubAllEnvs();
  });

  function staffRequest(path: string, actor: string, method = 'GET', body?: Record<string, unknown>) {
    return new Request(`http://localhost/api/${path}`, {
      method, headers: { Authorization: `Bearer ${actor}`, 'content-type': 'application/json' },
      body: body && JSON.stringify(body),
    });
  }

  async function setup() {
    const restaurant = randomUUID();
    const admin = randomUUID();
    const waiter = randomUUID();
    const nextWaiter = randomUUID();
    const cook = randomUUID();
    const table = randomUUID();
    const session = randomUUID();
    const guest = randomUUID();
    const category = randomUUID();
    const token = randomUUID();

    await db.query('INSERT INTO restaurants (id, name, slug) VALUES ($1,$1::uuid::text,$1::uuid::text)', [restaurant]);
    await db.query("INSERT INTO restaurant_settings (restaurant_id, name) VALUES ($1, 'Restaurante de prueba')", [restaurant]);
    await db.query(`
      INSERT INTO staff (user_id, restaurant_id, name, role)
      VALUES ($1,$4,'Administrador','admin'), ($2,$4,'Mesero','waiter'), ($3,$4,'Cocina','kitchen'), ($5,$4,'Relevo','waiter')
    `, [admin, waiter, cook, restaurant, nextWaiter]);
    await db.query(
      "INSERT INTO tables (id, restaurant_id, table_number, status, assigned_waiter_id) VALUES ($1,$2,101,'occupied',$3)",
      [table, restaurant, waiter],
    );
    await db.query(
      'INSERT INTO sessions (id, restaurant_id, table_id, code, waiter_id) VALUES ($1,$2,$3,$1::uuid::text,$4)',
      [session, restaurant, table, waiter],
    );
    await db.query('UPDATE tables SET current_session_id = $1 WHERE id = $2', [session, table]);
    await db.query('INSERT INTO session_tables (session_id, table_id, is_primary) VALUES ($1,$2,true)', [session, table]);
    await db.query("INSERT INTO session_users (id, restaurant_id, session_id, name) VALUES ($1,$2,$3,'Cliente')", [guest, restaurant, session]);
    await db.query(`
      INSERT INTO guest_access_tokens (session_id, session_user_id, token_hash, expires_at)
      VALUES ($1,$2,encode(digest($3, 'sha256'), 'hex'), now() + interval '1 hour')
    `, [session, guest, token]);
    await db.query("INSERT INTO menu_categories (id, restaurant_id, name) VALUES ($1,$2,'Platos')", [category, restaurant]);

    return { restaurant, admin, waiter, nextWaiter, cook, session, table, category, token };
  }

  async function getMenu(admin: string) {
    const response = await menu.GET(staffRequest('admin/menu', admin));
    expect(response.status).toBe(200);
    return response.json();
  }

  async function addDish(visit: Awaited<ReturnType<typeof setup>>, name: string, service_course_id?: string) {
    const response = await menu.POST(staffRequest('admin/menu', visit.admin, 'POST', {
      name, price: 10, category_id: visit.category, service_course_id,
    }));
    expect(response.status).toBe(201);
    return (await response.json()).data.id as string;
  }

  async function placeOrder({ token, session }: Pick<Awaited<ReturnType<typeof setup>>, 'token' | 'session'>, menuItems: string[], qty = 1) {
    const response = await order.POST(new Request('http://localhost/api/order/create', {
      method: 'POST', headers: { cookie: `teburu_guest_access=${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ session_id: session, operation_id: randomUUID(), items: menuItems.map((menu_item_id, index) => ({ menu_item_id, qty, notes: `Nota ${index}` })) }),
    }));
    expect(response.status).toBe(200);
    return (await response.json()).order_id as string;
  }

  async function viewSalon(waiter: string) {
    const response = await salon.GET(staffRequest('salon', waiter));
    expect(response.status).toBe(200);
    return response.json();
  }

  it('shows the oldest pending ready batch after a partial delivery', async () => {
    const t = (minutes: number) => { clock.time = new Date(Date.UTC(2026, 7, 28, 0, minutes)); };
    try {
      t(0);
      const visit = await setup();
      const soup = await addDish(visit, 'Sopa');
      const orderId = await placeOrder(visit, [soup], 3);
      const { order_item_id } = (await viewSalon(visit.waiter)).data[0].active_orders[0].items[0];
      const work = async (status: string, version: number, quantity?: number) => {
        const res = await kitchen.POST(staffRequest('kds/update', visit.cook, 'POST', {
          session_id: visit.session, item_id: order_item_id, status, version, quantity, operation_id: randomUUID(),
        }));
        expect(res.status).toBe(200);
      };
      await work('preparing', 0);
      await work('ready', 1, 1);
      t(4);
      await work('ready', 2, 2);
      t(5);
      const alerts = async () => (await viewSalon(visit.waiter)).ready_item_alerts;
      expect(await alerts()).toMatchObject([{ order_item_id, servable_quantity: 3, wait_ms: 300000, is_delayed: true }]);

      t(7);
      const { session_id, assignment_revision, service_revision, version } = (await alerts())[0];
      const res = await delivery.POST(staffRequest('orders/deliver', visit.waiter, 'POST', {
        session_id, assignment_revision, service_revision, version, order_id: orderId, order_item_id,
        quantity: 1, operation_id: randomUUID(),
      }));
      expect(res.status).toBe(200);
      t(8);
      expect(await alerts()).toMatchObject([{ order_item_id, servable_quantity: 2, wait_ms: 240000, is_delayed: false }]);

      const { data: currentSettings } = await (await settings.GET(staffRequest('admin/settings', visit.admin))).json();
      expect(currentSettings.service_delay_minutes).toBe(5);
      const updateThreshold = (actor: string, service_delay_minutes?: number) =>
        settings.PATCH(staffRequest('admin/settings', actor, 'PATCH', { ...currentSettings, service_delay_minutes }));
      expect((await updateThreshold((await setup()).admin, 4)).status).toBe(404);
      expect((await updateThreshold(visit.admin, 0)).status).toBe(400);
      expect((await updateThreshold(visit.admin, 4)).status).toBe(200);
      expect((await updateThreshold(visit.admin)).status).toBe(200);
      expect(await alerts()).toMatchObject([{ order_item_id, servable_quantity: 2, wait_ms: 240000, is_delayed: true }]);

      const reassigned = await tables.PATCH(staffRequest('admin/tables', visit.admin, 'PATCH', {
        id: visit.table, assigned_waiter_id: visit.nextWaiter,
      }));
      expect(reassigned.status).toBe(200);
      expect(await alerts()).toEqual([]);
      t(9);
      const { ready_item_alerts: [received] } = await viewSalon(visit.nextWaiter);
      expect(received).toMatchObject({ order_item_id, servable_quantity: 2, wait_ms: 300000, is_delayed: true });
      const confirmLatest = await delivery.POST(staffRequest('orders/deliver', visit.nextWaiter, 'POST', {
        session_id, order_id: orderId, order_item_id, assignment_revision: received.assignment_revision,
        service_revision: received.service_revision, version: received.version, quantity: 2, operation_id: randomUUID(),
      }));
      expect(confirmLatest.status).toBe(200);
      const confirmation = await confirmLatest.json();
      expect((await viewSalon(visit.nextWaiter)).ready_item_alerts).toEqual([]);
      t(20);
      const restored = await correction.POST(staffRequest('orders/corrections', visit.nextWaiter, 'POST', {
        session_id, order_id: orderId, order_item_id, assignment_revision: received.assignment_revision,
        kind: 'delivery', version: confirmation.item.version, delivery_event_id: confirmation.delivery.id,
        quantity: 1, reason: 'Una unidad no salió', operation_id: randomUUID(),
      }));
      expect(restored.status).toBe(200);
      expect((await viewSalon(visit.nextWaiter)).ready_item_alerts).toMatchObject([
        { order_item_id, servable_quantity: 1, wait_ms: 300000, is_delayed: true },
      ]);

      t(21);
      const { item: returned } = await restored.json();
      const rework = await correction.POST(staffRequest('orders/corrections', visit.cook, 'POST', {
        session_id, order_id: orderId, order_item_id, kind: 'preparation', version: returned.version,
        quantity: 1, reason: 'Falta cocción', operation_id: randomUUID(),
      }));
      expect(rework.status).toBe(200);
      expect((await viewSalon(visit.nextWaiter)).ready_item_alerts).toEqual([]);
      t(23);
      const { item: reworked } = await rework.json();
      await work('ready', reworked.version, 1);
      t(24);
      expect((await viewSalon(visit.nextWaiter)).ready_item_alerts).toMatchObject([
        { order_item_id, servable_quantity: 1, wait_ms: 420000, is_delayed: true },
      ]);
    } finally {
      clock.time = null;
    }
  });

  it('runs a complete course clock only while the whole course can be served', async () => {
    const t = (minutes: number) => { clock.time = new Date(Date.UTC(2026, 7, 28, 0, minutes)); };
    try {
      t(0);
      const visit = await setup();
      const addCourse = await courses.POST(staffRequest('admin/menu/service-courses', visit.admin, 'POST', { name: 'Fuertes' }));
      expect(addCourse.status).toBe(201);
      const { data: { id: mains } } = await addCourse.json();
      const menuItems = [
        await addDish(visit, 'Entrada'), await addDish(visit, 'Arroz', mains),
        await addDish(visit, 'Pescado', mains), await addDish(visit, 'Papa', mains),
      ];
      const order_id = await placeOrder(visit, menuItems);
      const session_id = visit.session;
      const context = { order_id, session_id, assignment_revision: '0' };
      const floor = () => viewSalon(visit.waiter);
      const getOrder = async () => (await floor()).data[0].active_orders[0];
      const courseAlerts = async () => (await floor()).ready_course_alerts;
      const initial = await getOrder();
      const line = (name: string) => initial.items.find((item: { item_name: string }) => item.item_name === name).order_item_id as string;
      const starter = line('Entrada');
      const rice = line('Arroz');
      const fish = line('Pescado');
      const potato = line('Papa');
      const work = async (item_id: string, status: string, version: number, reason?: string) => {
        const response = await kitchen.POST(staffRequest('kds/update', visit.cook, 'POST', {
          session_id, item_id, status, version, reason, operation_id: randomUUID(),
        }));
        expect(response.status).toBe(200);
      };
      const confirm = async (service_course_id: string) => {
        const response = await delivery.POST(staffRequest('orders/deliver', visit.waiter, 'POST', {
          ...context, service_course_id, service_revision: (await getOrder()).service_revision, operation_id: randomUUID(),
        }));
        expect(response.status).toBe(200);
        return response.json();
      };
      for (const id of [starter, rice, fish, potato]) await work(id, 'preparing', 0);
      await work(starter, 'ready', 1);
      await work(rice, 'ready', 1);
      t(2);
      expect((await floor()).ready_item_alerts).toMatchObject([{ order_item_id: starter, wait_ms: 120000 }]);
      const changed = await mode.PATCH(staffRequest('orders/delivery-mode', visit.waiter, 'PATCH', {
        ...context, service_revision: (await getOrder()).service_revision, delivery_mode: 'by_course', operation_id: randomUUID(),
      }));
      expect(changed.status).toBe(200);

      t(3);
      expect(await courseAlerts()).toMatchObject([{ service_course_name: 'General', wait_ms: 60000 }]);
      const { deliveries: [served] } = await confirm(visit.restaurant);
      expect(await courseAlerts()).toEqual([]);

      t(4);
      const batchReady = (version: number) => kitchenBulk.POST(staffRequest('kds/bulk', visit.cook, 'POST', {
        items: [{ session_id, item_id: fish, version: 1 }, { session_id, item_id: potato, version }],
        status: 'ready', operation_id: randomUUID(),
      }));
      expect((await batchReady(0)).status).toBe(409);
      expect(await courseAlerts()).toEqual([]);
      expect((await batchReady(1)).status).toBe(200);
      t(9);
      expect(await courseAlerts()).toMatchObject([{ service_course_id: mains, servable_quantity: 3, wait_ms: 300000, is_delayed: true }]);
      const corrected = await correction.POST(staffRequest('orders/corrections', visit.waiter, 'POST', {
        ...context, kind: 'delivery', order_item_id: starter, version: served.item.version,
        delivery_event_id: served.delivery.id, quantity: 1, reason: 'Se confirmó por error', operation_id: randomUUID(),
      }));
      expect(corrected.status).toBe(200);
      t(12);
      expect(await courseAlerts()).toMatchObject([{ service_course_name: 'General', wait_ms: 240000 }]);
      await confirm(visit.restaurant);
      expect(await courseAlerts()).toMatchObject([{ service_course_id: mains, wait_ms: 300000 }]);

      t(13);
      const needsWork = await correction.POST(staffRequest('orders/corrections', visit.cook, 'POST', {
        ...context, kind: 'preparation', order_item_id: rice, version: 2,
        quantity: 1, reason: 'Falta cocción', operation_id: randomUUID(),
      }));
      expect(needsWork.status).toBe(200);
      expect(await courseAlerts()).toEqual([]);
      t(16);
      await work(rice, 'cancelled', 3, 'Ingrediente agotado');
      t(17);
      expect(await courseAlerts()).toMatchObject([{ service_course_id: mains, servable_quantity: 2, wait_ms: 420000 }]);
      await confirm(mains);
      expect(await courseAlerts()).toEqual([]);
    } finally {
      clock.time = null;
    }
  });

  it('preserves the course, course order, and separate notes captured at checkout when the catalog changes', async () => {
    const visit = await setup();
    const { service_courses: [general] } = await getMenu(visit.admin);
    expect(general).toMatchObject({ name: 'General', sort_order: 0 });
    const added = await courses.POST(staffRequest('admin/menu/service-courses', visit.admin, 'POST', { name: 'Fuertes' }));
    expect(added.status).toBe(201);
    const { data: mains } = await added.json();
    const soup = await addDish(visit, 'Sopa');
    const rice = await addDish(visit, 'Arroz', mains.id);
    const before = await placeOrder(visit, [rice, soup, soup]);
    const edited = await courses.PATCH(staffRequest('admin/menu/service-courses', visit.admin, 'PATCH', { id: mains.id, name: 'Principales' }));
    expect(edited.status).toBe(200);
    const reordered = await courses.PATCH(staffRequest('admin/menu/service-courses', visit.admin, 'PATCH', { ids: [mains.id, general.id] }));
    expect(reordered.status).toBe(200);
    const other = await setup();
    const foreignAssignment = await menu.PATCH(staffRequest('admin/menu', other.admin, 'PATCH', { id: soup, service_course_id: mains.id }));
    expect(foreignAssignment.status).toBe(404);
    const reassigned = await menu.PATCH(staffRequest('admin/menu', visit.admin, 'PATCH', { id: soup, service_course_id: mains.id }));
    expect(reassigned.status).toBe(200);
    const lemonade = await addDish(visit, 'Limonada');
    const after = await placeOrder(visit, [rice, soup, lemonade]);

    const { data: [{ active_orders: orders }] } = await viewSalon(visit.waiter);
    expect(orders.find((entry: { order_id: string }) => entry.order_id === before).items.sort((a: { notes: string }, b: { notes: string }) => a.notes.localeCompare(b.notes))).toEqual([
      expect.objectContaining({ item_name: 'Arroz', service_course_name: 'Fuertes', service_course_order: 1 }),
      expect.objectContaining({ item_name: 'Sopa', notes: 'Nota 1', service_course_name: 'General', service_course_order: 0 }),
      expect.objectContaining({ item_name: 'Sopa', notes: 'Nota 2', service_course_name: 'General', service_course_order: 0 }),
    ]);
    expect(orders.find((entry: { order_id: string }) => entry.order_id === after).items.sort((a: { notes: string }, b: { notes: string }) => a.notes.localeCompare(b.notes))).toEqual([
      expect.objectContaining({ item_name: 'Arroz', service_course_name: 'Principales', service_course_order: 0 }),
      expect.objectContaining({ item_name: 'Sopa', service_course_name: 'Principales', service_course_order: 0 }),
      expect.objectContaining({ item_name: 'Limonada', service_course_name: 'General', service_course_order: 1 }),
    ]);
  });
  it('confirms the complete course once and preserves the delivery mode after corrections', async () => {
    const visit = await setup();
    const soup = await addDish(visit, 'Sopa');
    const bread = await addDish(visit, 'Pan');
    const orderId = await placeOrder(visit, [soup, bread]);
    const initial = (await viewSalon(visit.waiter)).data[0].active_orders[0];
    expect(initial.delivery_mode).toBe('as_ready');
    const target = { session_id: visit.session, order_id: orderId, assignment_revision: '0' };
    const changeMode = (delivery_mode: string, service_revision: string) =>
      mode.PATCH(staffRequest('orders/delivery-mode', visit.waiter, 'PATCH', {
        ...target, delivery_mode, service_revision, operation_id: randomUUID(),
      }));
    expect((await changeMode('by_course', initial.service_revision)).status).toBe(200);

    const setKitchen = (item: string, version: number, status: string) =>
      kitchen.POST(staffRequest('kds/update', visit.cook, 'POST', {
        item_id: item, session_id: visit.session, status, version, operation_id: randomUUID(),
      }));
    const [first, second] = initial.items.map((line: { order_item_id: string }) => line.order_item_id);
    expect((await setKitchen(first, 0, 'preparing')).status).toBe(200);
    expect((await setKitchen(first, 1, 'ready')).status).toBe(200);
    await expect(viewSalon(visit.waiter)).resolves.toMatchObject({ ready_item_alerts: [], ready_course_alerts: [] });
    expect((await setKitchen(second, 0, 'preparing')).status).toBe(200);
    expect((await setKitchen(second, 1, 'ready')).status).toBe(200);
    const { ready_item_alerts, ready_course_alerts: [alert] } = await viewSalon(visit.waiter);
    expect(ready_item_alerts).toEqual([]);
    expect(alert).toMatchObject({ service_course_name: 'General', servable_quantity: 2 });

    const attempt = { ...target, service_course_id: alert.service_course_id, service_revision: alert.service_revision, operation_id: randomUUID() };
    const confirm = () => delivery.POST(staffRequest('orders/deliver', visit.waiter, 'POST', attempt));
    const delivered = await confirm();
    expect(delivered.status).toBe(200);
    const receipt = await delivered.json();
    expect(receipt.deliveries).toHaveLength(2);
    expect(receipt.deliveries[0].delivery.created_at).toBe(receipt.deliveries[1].delivery.created_at);
    await expect((await confirm()).json()).resolves.toEqual(receipt);
    for (const { item, delivery: event } of receipt.deliveries) {
      const corrected = await correction.POST(staffRequest('orders/corrections', visit.waiter, 'POST', {
        ...target, kind: 'delivery', order_item_id: item.id, version: item.version,
        delivery_event_id: event.id, quantity: 1, reason: 'Se confirmó por error', operation_id: randomUUID(),
      }));
      expect(corrected.status).toBe(200);
    }
    const corrected = (await viewSalon(visit.waiter)).data[0].active_orders[0];
    expect(corrected).toMatchObject({ delivery_mode: 'by_course', delivery_mode_locked: true });
    expect((await changeMode('as_ready', corrected.service_revision)).status).toBe(409);
    const stale = await delivery.POST(staffRequest('orders/deliver', visit.waiter, 'POST', { ...attempt, operation_id: randomUUID() }));
    expect(stale.status).toBe(409);
  });


  it.each(['as_ready', 'by_course'] as const)('enforces the sequence in %s after cancellation and correction', async (deliveryMode) => {
    const visit = await setup();
    const addCourse = async (name: string) => {
      const response = await courses.POST(staffRequest('admin/menu/service-courses', visit.admin, 'POST', { name }));
      expect(response.status).toBe(201);
      return (await response.json()).data.id as string;
    };
    const entry = await addDish(visit, 'Entrada');
    const main = await addDish(visit, 'Fuerte', await addCourse('Fuertes'));
    const dessertId = await addDish(visit, 'Postre', await addCourse('Postres'));
    const coffeeId = await addDish(visit, 'Café', await addCourse('Bebidas finales'));
    const orderId = await placeOrder(visit, [entry, main, dessertId, coffeeId]);
    const target = { session_id: visit.session, order_id: orderId, assignment_revision: '0' };
    const getOrder = async () => (await viewSalon(visit.waiter)).data[0].active_orders[0];
    const initial = await getOrder();
    if (deliveryMode === 'by_course') {
      const response = await mode.PATCH(staffRequest('orders/delivery-mode', visit.waiter, 'PATCH', {
        ...target, delivery_mode: deliveryMode, service_revision: initial.service_revision, operation_id: randomUUID(),
      }));
      expect(response.status).toBe(200);
    }

    const [first, second, third, fourth] = initial.items;
    const kitchenAction = (line: { order_item_id: string }, version: number, status: string) =>
      kitchen.POST(staffRequest('kds/update', visit.cook, 'POST', {
        item_id: line.order_item_id, session_id: visit.session, status, version, reason: 'Ingrediente agotado', operation_id: randomUUID(),
      }));
    for (const line of [second, third, fourth]) {
      expect((await kitchenAction(line, 0, 'preparing')).status).toBe(200);
      expect((await kitchenAction(line, 1, 'ready')).status).toBe(200);
    }
    const alerts = async () => {
      const floor = await viewSalon(visit.waiter);
      return deliveryMode === 'by_course' ? floor.ready_course_alerts : floor.ready_item_alerts;
    };
    const confirm = async (line: { order_item_id: string; version: number; service_course_id: string }) => {
      const selection = deliveryMode === 'by_course'
        ? { service_course_id: line.service_course_id, service_revision: (await getOrder()).service_revision }
        : { order_item_id: line.order_item_id, version: line.version, quantity: 1 };
      return delivery.POST(staffRequest('orders/deliver', visit.waiter, 'POST', { ...target, ...selection, operation_id: randomUUID() }));
    };
    expect(await alerts()).toEqual([]);
    expect((await confirm({ ...second, version: 2 })).status).toBe(409);
    expect((await kitchenAction(first, 0, 'cancelled')).status).toBe(200);
    expect(await alerts()).toMatchObject([{ service_course_name: 'Fuertes' }]);

    const mainDelivery = await confirm({ ...second, version: 2 });
    expect(mainDelivery.status).toBe(200);
    const receipt = await mainDelivery.json();
    expect(await alerts()).toMatchObject([{ service_course_name: 'Postres' }]);
    expect((await confirm({ ...third, version: 2 })).status).toBe(200);
    expect(await alerts()).toMatchObject([{ service_course_name: 'Bebidas finales' }]);

    const { item, delivery: event } = deliveryMode === 'by_course' ? receipt.deliveries[0] : receipt;
    const corrected = await correction.POST(staffRequest('orders/corrections', visit.waiter, 'POST', {
      ...target, kind: 'delivery', order_item_id: item.id, version: item.version,
      delivery_event_id: event.id, quantity: 1, reason: 'El plato quedó en cocina', operation_id: randomUUID(),
    }));
    expect(corrected.status).toBe(200);
    expect(await alerts()).toMatchObject([{ service_course_name: 'Fuertes' }]);
    expect((await confirm({ ...fourth, version: 2 })).status).toBe(409);
    expect((await getOrder()).items).toMatchObject([
      { item_name: 'Entrada', cancelled_quantity: 1, pending_quantity: 0 },
      { item_name: 'Fuerte', served_quantity: 0, pending_quantity: 1 },
      { item_name: 'Postre', served_quantity: 1, pending_quantity: 0 },
      { item_name: 'Café', served_quantity: 0, pending_quantity: 1 },
    ]);
  });
});
