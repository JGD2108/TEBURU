import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({ auth: { getUser: async (token: string) => ({ data: { user: { id: token } } }) } }),
}));

const restaurantId = '00000000-0000-0000-0000-000000000001';
const adminId = randomUUID();
const kitchenId = randomUUID();
const waiterId = randomUUID();
const method = (path: string, actor?: string, body?: object, guestCookie?: string) => new Request(`http://localhost/api/${path}`, {
  method: body ? 'POST' : 'GET',
  headers: {
    ...(actor && { Authorization: `Bearer ${actor}` }),
    ...(body && { 'Content-Type': 'application/json' }),
    ...(guestCookie && { Cookie: guestCookie }),
  },
  body: body && JSON.stringify(body),
});

describe.skipIf(process.env.RUN_CANCELLATION_DB_TESTS !== 'true')('cancel pending units on PostgreSQL', () => {
  let db: typeof import('@/lib/db');
  let cancel: typeof import('../kds/update/route').POST;
  let salon: typeof import('../salon/route').GET;
  let deliver: typeof import('./deliver/route').POST;
  let account: typeof import('../table/bill/route').GET;
  let orders: typeof import('../table/orders/route').GET;
  let split: typeof import('../table/bill-splits/route').POST;
  let roulette: typeof import('../table/payer-roulette/route').POST;
  let checkout: typeof import('../table/checkout/route').POST;
  let history: typeof import('../history/route').GET;
  let menuItemId: string;
  let tableNumber = 900000 + Date.now() % 1000000;

  beforeAll(async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://127.0.0.1');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'native-db-test');
    db = await import('@/lib/db');
    ({ POST: cancel } = await import('../kds/update/route'));
    ({ GET: salon } = await import('../salon/route'));
    ({ POST: deliver } = await import('./deliver/route'));
    ({ GET: account } = await import('../table/bill/route'));
    ({ GET: orders } = await import('../table/orders/route'));
    ({ POST: split } = await import('../table/bill-splits/route'));
    ({ POST: roulette } = await import('../table/payer-roulette/route'));
    ({ POST: checkout } = await import('../table/checkout/route'));
    ({ GET: history } = await import('../history/route'));
    await db.query(`INSERT INTO staff (restaurant_id, user_id, role, name) VALUES
       ($1, $2, 'admin', 'Admin'), ($1, $3, 'kitchen', 'Cocina'), ($1, $4, 'waiter', 'Mesero')`,
    [restaurantId, adminId, kitchenId, waiterId]);
    const { rows: [category] } = await db.query(
      'INSERT INTO menu_categories (restaurant_id, name) VALUES ($1, $2) RETURNING id',
      [restaurantId, `DB cancellation ${randomUUID()}`],
    );
    const { rows: [item] } = await db.query(
      "INSERT INTO menu_items (restaurant_id, category_id, name, price) VALUES ($1, $2, 'Taco', 99) RETURNING id",
      [restaurantId, category.id],
    );
    menuItemId = item.id;
  });

  afterAll(async () => {
    vi.unstubAllEnvs();
    await db?.default.end();
  });

  async function visit(quantity: number, ready: number) {
    const { rows: [table] } = await db.query(
      "INSERT INTO tables (restaurant_id, table_number, status, assigned_waiter_id) VALUES ($1, $2, 'occupied', $3) RETURNING id",
      [restaurantId, tableNumber++, waiterId],
    );
    const { rows: [session] } = await db.query(
      'INSERT INTO sessions (restaurant_id, table_id, code, waiter_id) VALUES ($1, $2, $3, $4) RETURNING id',
      [restaurantId, table.id, randomUUID(), waiterId],
    );
    await db.query('UPDATE tables SET current_session_id = $1 WHERE id = $2', [session.id, table.id]);
    await db.query('INSERT INTO session_tables (session_id, table_id, is_primary) VALUES ($1, $2, true)', [session.id, table.id]);
    const { rows: [guest] } = await db.query(
      "INSERT INTO session_users (restaurant_id, session_id, name) VALUES ($1, $2, 'Alicia') RETURNING id",
      [restaurantId, session.id],
    );
    const token = randomUUID();
    await db.query(`INSERT INTO guest_access_tokens (session_id, session_user_id, token_hash, expires_at)
      VALUES ($1, $2, encode(digest($3, 'sha256'), 'hex'), now() + interval '1 hour')`, [session.id, guest.id, token]);
    const { rows: [order] } = await db.query(
      'INSERT INTO orders (restaurant_id, session_id, user_id) VALUES ($1, $2, $3) RETURNING id',
      [restaurantId, session.id, guest.id],
    );
    const { rows: [item] } = await db.query(
      `INSERT INTO order_items (restaurant_id, order_id, menu_item_id, item_name, quantity, ready_quantity, kitchen_status, ready_at, unit_price)
       VALUES ($1, $2, $3, 'Taco pedido', $4, $5, $6, CASE WHEN $5 > 0 THEN now() END, 10.25) RETURNING id, version`,
      [restaurantId, order.id, menuItemId, quantity, ready, ready === quantity ? 'ready' : 'preparing'],
    );
    return {
      tableId: table.id, orderId: order.id, guestId: guest.id, guestCookie: `teburu_guest_access=${token}`,
      target: { session_id: session.id, item_id: item.id, version: item.version },
    };
  }

  it('cancels units still in preparation first and leaves the service alert available', async () => {
    const { target } = await visit(2, 1);
    const response = await cancel(method('kds/update', kitchenId, {
      ...target, status: 'cancelled', quantity: 1, operation_id: randomUUID(), reason: 'Faltó un ingrediente',
    }));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      item: { quantity: 2, cancelled_quantity: 1, ready_quantity: 1, served_quantity: 0, preparing_quantity: 0, pending_quantity: 1, kitchen_status: 'ready' },
    });
    const floor = await salon(method('salon', waiterId));
    await expect(floor.json()).resolves.toMatchObject({
      ready_item_alerts: expect.arrayContaining([
        expect.objectContaining({ order_item_id: target.item_id, pending_quantity: 1, servable_quantity: 1 }),
      ]),
    });
  });

  it('keeps the served unit in the account and uses its recorded price for a new split and roulette', async () => {
    const { target, guestCookie, guestId, orderId, tableId } = await visit(3, 3);
    const { ready_item_alerts: alerts } = await (await salon(method('salon', waiterId))).json();
    const alert = alerts.find((entry: { order_item_id: string }) => entry.order_item_id === target.item_id);
    const delivery = await deliver(method('orders/deliver', waiterId, {
      order_id: orderId, order_item_id: target.item_id, session_id: target.session_id,
      version: alert.version, assignment_revision: alert.assignment_revision, quantity: 1, operation_id: randomUUID(),
    }));
    expect(delivery.status).toBe(200);
    const { item: delivered, delivery: originalDelivery } = await delivery.json();

    const payload = { ...target, version: delivered.version, status: 'cancelled', quantity: 2,
      operation_id: randomUUID(), reason: '  No quedan porciones  ' };
    const response = await cancel(method('kds/update', adminId, payload));
    expect(response.status).toBe(200);
    const receipt = await response.json();
    expect(receipt).toMatchObject({ item: {
      quantity: 3, ready_quantity: 1, served_quantity: 1, cancelled_quantity: 2, pending_quantity: 0, servable_quantity: 0,
    } });
    await expect((await cancel(method('kds/update', adminId, payload))).json()).resolves.toEqual(receipt);
    expect((await cancel(method('kds/update', adminId, { ...payload, operation_id: randomUUID() }))).status).toBe(409);
    const { ready_item_alerts: remaining } = await (await salon(method('salon', waiterId))).json();
    expect(remaining).not.toContainEqual(expect.objectContaining({ order_item_id: target.item_id }));

    await expect((await account(method('table/bill', undefined, undefined, guestCookie))).json()).resolves.toMatchObject({
      data: { total: 10.25, guests: [{ id: guestId, own_total: 10.25 }] },
    });
    await expect((await orders(method('table/orders', undefined, undefined, guestCookie))).json()).resolves.toMatchObject({
      data: [{ item_name: 'Taco pedido', qty: 1, price: 10.25 }],
    });
    const newSplit = await split(method('table/bill-splits', undefined, { session_id: target.session_id, operation_id: randomUUID(), mode: 'own_items' }, guestCookie));
    expect(newSplit.status).toBe(201);
    await expect(newSplit.json()).resolves.toMatchObject({ data: { total: 10.25, participants: [{ guestId, amount: 10.25 }] } });
    const spin = await roulette(method('table/payer-roulette', undefined, { session_id: target.session_id, operation_id: randomUUID(), participant_ids: [guestId] }, guestCookie));
    expect(spin.status).toBe(201);
    await expect(spin.json()).resolves.toMatchObject({ data: { total: 10.25, winner_id: guestId } });

    const closed = await checkout(method('table/checkout', waiterId, {
      table_id: tableId, session_id: target.session_id, assignment_revision: '0', operation_id: randomUUID(),
    }));
    expect(closed.status).toBe(200);
    const report = await (await history(method('history', adminId))).json();
    expect(report.data).toContainEqual(expect.objectContaining({
      session_id: target.session_id,
      total_spent: '10.25',
      orders_detail: [expect.objectContaining({ items: [expect.objectContaining({
        quantity: 3, consumed_quantity: 1, cancelled_quantity: 2, served_quantity: 1,
        events: [
          expect.objectContaining({ id: originalDelivery.id, type: 'item_delivered', quantity: 1 }),
          expect.objectContaining({ type: 'item_cancelled', quantity: 2, reason: 'No quedan porciones', actor_name: 'Admin' }),
        ],
      })] })],
    }));
  });

  it('rejects cancellation by a waiter, requires a reason and closes open visits with the current consumption', async () => {
    const { target, tableId } = await visit(1, 0);
    const payload = { ...target, status: 'cancelled', quantity: 1, operation_id: randomUUID() };
    expect((await cancel(method('kds/update', waiterId, { ...payload, reason: 'Falta en cocina' }))).status).toBe(403);
    expect((await cancel(method('kds/update', kitchenId, { ...payload, reason: '   ' }))).status).toBe(400);
    expect((await cancel(method('kds/update', kitchenId, { ...payload, quantity: 2, reason: 'Falta en cocina' }))).status).toBe(409);

    // Mirror the quantity backfill for a cancellation from the earlier workflow.
    async function backfill(itemId: string) {
      await db.query("UPDATE order_items SET kitchen_status = 'cancelled', cancelled_quantity = quantity WHERE id = $1", [itemId]);
    }
    await backfill(target.item_id);
    const previousVisit = await visit(1, 0);
    await backfill(previousVisit.target.item_id);
    await db.query("UPDATE sessions SET status = 'closed', ended_at = now(), use_legacy_history_amount = true WHERE id = $1",
      [previousVisit.target.session_id]);
    const closed = await checkout(method('table/checkout', waiterId, {
      table_id: tableId, session_id: target.session_id, assignment_revision: '0', operation_id: randomUUID(),
    }));
    expect(closed.status).toBe(200);
    const report = await (await history(method('history', adminId))).json();
    expect(report.data).toContainEqual(expect.objectContaining({
      session_id: target.session_id, total_spent: '0.00',
      orders_detail: [expect.objectContaining({ items: [expect.objectContaining({ quantity: 1 })] })],
    }));
    expect(report.data).toContainEqual(expect.objectContaining({
      session_id: previousVisit.target.session_id, total_spent: '10.25',
      orders_detail: [expect.objectContaining({ items: [expect.objectContaining({ quantity: 1 })] })],
    }));
  });
});
