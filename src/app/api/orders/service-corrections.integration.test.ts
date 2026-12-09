import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    auth: { getUser: async (token: string) => ({ data: { user: { id: token } }, error: null }) },
  }),
}));

const nativeDatabase = process.env.SERVICE_CORRECTIONS_TEST_DATABASE_URL;
const integration = describe.skipIf(!nativeDatabase);

integration('service corrections against PostgreSQL', () => {
  let db: typeof import('@/lib/db');
  let correct: typeof import('./corrections/route').POST;
  let deliver: typeof import('./deliver/route').POST;
  let salon: typeof import('../salon/route').GET;
  let checkout: typeof import('../table/checkout/route').POST;

  beforeAll(async () => {
    if (!nativeDatabase || !/^postgresql:\/\/postgres@127\.0\.0\.1:\d+\/teburu_[a-z0-9_]+$/.test(nativeDatabase)) {
      throw new Error('Use a disposable local PostgreSQL database for these tests');
    }
    vi.stubEnv('DATABASE_URL', nativeDatabase);
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://localhost');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'local-token');
    db = await import('@/lib/db');
    ({ POST: correct } = await import('./corrections/route'));
    ({ POST: deliver } = await import('./deliver/route'));
    ({ GET: salon } = await import('../salon/route'));
    ({ POST: checkout } = await import('../table/checkout/route'));
  });

  afterAll(async () => {
    await db?.default.end();
    vi.unstubAllEnvs();
  });

  function request(path: string, actor: string, body?: Record<string, unknown>) {
    return new Request(`http://localhost/api/${path}`, body ? {
      method: 'POST', headers: { Authorization: `Bearer ${actor}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    } : { headers: { Authorization: `Bearer ${actor}` } });
  }

  async function fixture(quantity = 3) {
    const restaurant = randomUUID();
    const waiter = randomUUID();
    const otherWaiter = randomUUID();
    const kitchen = randomUUID();
    const admin = randomUUID();
    const table = randomUUID();
    const session = randomUUID();
    const guest = randomUUID();
    const order = randomUUID();
    const category = randomUUID();
    const menuItem = randomUUID();
    const item = randomUUID();
    await db.query('INSERT INTO restaurants (id, name, slug) VALUES ($1, $1::uuid::text, $1::uuid::text)', [restaurant]);
    await db.query(
      `INSERT INTO staff (user_id, restaurant_id, name, role) VALUES
       ($1,$5,'Mesero','waiter'), ($2,$5,'Otro mesero','waiter'), ($3,$5,'Cocina','kitchen'), ($4,$5,'Admin','admin')`,
      [waiter, otherWaiter, kitchen, admin, restaurant],
    );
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
    await db.query("INSERT INTO menu_categories (id, restaurant_id, name) VALUES ($1,$2,'Platos')", [category, restaurant]);
    await db.query("INSERT INTO menu_items (id, restaurant_id, category_id, name, price) VALUES ($1,$2,$3,'Arepas',10)", [menuItem, restaurant, category]);
    await db.query('INSERT INTO orders (id, restaurant_id, session_id, user_id) VALUES ($1,$2,$3,$4)', [order, restaurant, session, guest]);
    await db.query(
      `INSERT INTO order_items (id, restaurant_id, order_id, menu_item_id, item_name, unit_price, quantity, kitchen_status, ready_quantity, ready_at)
       VALUES ($1,$2,$3,$4,'Arepas',10,$5,'ready',$5,now())`,
      [item, restaurant, order, menuItem, quantity],
    );
    return { kitchen, waiter, otherWaiter, admin, table, item, session, order, restaurant, deliveryTarget: {
      session_id: session, order_id: order, order_item_id: item, assignment_revision: '0',
    } };
  }

  it('returns only unserved ready units to preparation and removes the waiter alert', async () => {
    const visit = await fixture(2);
    const confirmed = await deliver(request('orders/deliver', visit.waiter, {
      ...visit.deliveryTarget, version: 0, operation_id: randomUUID(), quantity: 1,
    }));
    expect(confirmed.status).toBe(200);

    const attempt = {
      ...visit.deliveryTarget, kind: 'preparation', version: 1, operation_id: randomUUID(), quantity: 1,
      reason: 'Hace falta cocción',
    };
    expect((await correct(request('orders/corrections', visit.kitchen, { ...attempt, reason: '  ' }))).status).toBe(400);
    expect((await correct(request('orders/corrections', visit.kitchen, { ...attempt, quantity: 2 }))).status).toBe(409);
    const prepared = await correct(request('orders/corrections', visit.kitchen, attempt));
    expect(prepared.status).toBe(200);
    await expect(prepared.json()).resolves.toMatchObject({
      item: { ready_quantity: 1, served_quantity: 1, preparing_quantity: 1, pending_quantity: 1 },
      correction: { quantity: 1, reason: 'Hace falta cocción', actor_user_id: visit.kitchen },
    });

    const view = await salon(request('salon', visit.waiter));
    await expect(view.json()).resolves.toMatchObject({ ready_item_alerts: [] });
  });
  it('rectifies a particular confirmation after the order was fully served and preserves the original', async () => {
    const visit = await fixture(2);
    const response = await deliver(request('orders/deliver', visit.waiter, {
      ...visit.deliveryTarget, version: 0, operation_id: randomUUID(), quantity: 2,
    }));
    expect(response.status).toBe(200);
    const { delivery } = await response.json();
    const deliveredView = await salon(request('salon', visit.waiter));
    await expect(deliveredView.json()).resolves.toMatchObject({
      ready_item_alerts: [],
      data: [{ active_orders: [{
        status: 'delivered', items: [{
          order_item_id: visit.item, served_quantity: 2, pending_quantity: 0,
          delivery_history: [{ id: delivery.id, quantity: 2, correctable_quantity: 2, corrections: [] }],
        }],
      }] }],
    });

    const operationId = randomUUID();
    const attempt = {
      ...visit.deliveryTarget, kind: 'delivery', version: 1, operation_id: operationId,
      quantity: 1, delivery_event_id: delivery.id, reason: 'Solo se sirvió una unidad',
    };
    expect((await correct(request('orders/corrections', visit.otherWaiter, attempt))).status).toBe(403);

    const result = await correct(request('orders/corrections', visit.waiter, attempt));
    expect(result.status).toBe(200);
    const receipt = await result.json();
    expect(receipt).toMatchObject({
      item: { served_quantity: 1, servable_quantity: 1, pending_quantity: 1 },
      correction: {
        delivery_event_id: delivery.id, quantity: 1, reason: attempt.reason, actor_user_id: visit.waiter,
      },
    });
    await expect((await correct(request('orders/corrections', visit.waiter, attempt))).json()).resolves.toEqual(receipt);
    expect((await correct(request('orders/corrections', visit.waiter, {
      ...attempt, version: 2, operation_id: randomUUID(), quantity: 2,
    }))).status).toBe(409);

    const reopenedView = await salon(request('salon', visit.waiter));
    await expect(reopenedView.json()).resolves.toMatchObject({
      ready_item_alerts: [{ order_item_id: visit.item, servable_quantity: 1, pending_quantity: 1 }],
      data: [{ active_orders: [{
        items: [{
          delivery_history: [{
            id: delivery.id, quantity: 2, correctable_quantity: 1,
            corrections: [{ quantity: 1, reason: attempt.reason, actor_user_id: visit.waiter }],
          }],
        }],
      }] }],
    });
  });

  it('serializes an attempted preparation correction against a concurrent confirmation', async () => {
    const visit = await fixture(1);
    const payload = { ...visit.deliveryTarget, version: 0, quantity: 1 };
    const operations = await Promise.all([
      correct(request('orders/corrections', visit.kitchen, {
        ...payload, kind: 'preparation', reason: 'Hace falta cocción', operation_id: randomUUID(),
      })),
      deliver(request('orders/deliver', visit.waiter, { ...payload, operation_id: randomUUID() })),
    ]);
    expect(operations.map((response) => response.status).sort()).toEqual([200, 409]);
    const { data, ready_item_alerts } = await (await salon(request('salon', visit.waiter))).json();
    expect(ready_item_alerts).toEqual([]);
    expect(data[0].active_orders[0].items[0]).toMatchObject(operations[0].ok
      ? { ready_quantity: 0, served_quantity: 0, pending_quantity: 1 }
      : { ready_quantity: 1, served_quantity: 1, pending_quantity: 0 });
  });

  it('rejects a correction after checkout', async () => {
    const visit = await fixture(1);
    const confirmed = await deliver(request('orders/deliver', visit.waiter, {
      ...visit.deliveryTarget, version: 0, operation_id: randomUUID(), quantity: 1,
    }));
    const { delivery } = await confirmed.json();
    expect(confirmed.status).toBe(200);

    const closed = await checkout(request('table/checkout', visit.waiter, {
      table_id: visit.table, session_id: visit.session, assignment_revision: '0', operation_id: randomUUID(),
    }));
    expect(closed.status).toBe(200);

    const payload = {
      ...visit.deliveryTarget, version: 1, operation_id: randomUUID(), quantity: 1, reason: 'Se confirmó de más',
    };
    const correction = await correct(request('orders/corrections', visit.waiter, {
      ...payload, kind: 'delivery', delivery_event_id: delivery.id,
    }));
    expect(correction.status).toBe(409);
    expect((await correct(request('orders/corrections', visit.kitchen, { ...payload, kind: 'preparation' }))).status).toBe(409);
  });

  it('makes an open legacy delivery available for correction with its recorded timestamp', async () => {
    const visit = await fixture(2);
    await db.query(
      "UPDATE order_items SET served_quantity = quantity, delivered_at = '2026-01-01T16:10:00Z' WHERE id = $1",
      [visit.item],
    );
    const migration = await readFile('supabase/migrations/20260827100100_backfill_open_delivery_events.sql', 'utf8');
    await db.query(migration);
    const { data } = await (await salon(request('salon', visit.waiter))).json();
    const [original] = data[0].active_orders[0].items[0].delivery_history;
    expect(original).toMatchObject({
      confirmed_at: '2026-01-01T16:10:00+00:00', actor_user_id: null, quantity: 2, correctable_quantity: 2,
    });
    const response = await correct(request('orders/corrections', visit.waiter, {
      ...visit.deliveryTarget, kind: 'delivery', delivery_event_id: original.id, version: 0,
      operation_id: randomUUID(), quantity: 1, reason: 'Solo se sirvió una unidad',
    }));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      item: { served_quantity: 1, pending_quantity: 1 },
    });
  });

});