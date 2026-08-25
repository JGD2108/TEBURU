import { beforeEach, describe, expect, it, vi } from 'vitest';

const { getPoolClient, requireRole, client } = vi.hoisted(() => {
  const client = { query: vi.fn(), release: vi.fn() };
  return { getPoolClient: vi.fn().mockResolvedValue(client), requireRole: vi.fn(), client };
});

vi.mock('@/lib/db', () => ({ getPoolClient }));
vi.mock('@/lib/auth', () => ({ requireRole, isAuthorizationFailure: (value: unknown) => value instanceof Response }));

import { POST } from './route';

const requestFor = (body: unknown) => new Request('http://localhost/api/orders/deliver', {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
});

describe('POST /api/orders/deliver', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireRole.mockResolvedValue({ userId: 'staff-1', name: 'Waiter', role: 'waiter', restaurantId: 'restaurant-1' });
    getPoolClient.mockResolvedValue(client);
  });

  it('records pickup only from ready state', async () => {
    client.query.mockImplementation(async (sql: string) => {
      if (sql.includes('SELECT session_id')) return { rows: [{ session_id: 'session-1' }], rowCount: 1 };
      if (sql.includes('SELECT assigned_waiter_id')) return { rows: [{ assigned_waiter_id: 'staff-1' }], rowCount: 1 };
      if (sql.includes('SELECT o.id, s.waiter_id')) return { rows: [{ id: 'order-1', waiter_id: 'staff-1' }], rowCount: 1 };
      if (sql.includes('UPDATE orders SET status')) return { rows: [{ id: 'order-1' }], rowCount: 1 };
      return { rows: [], rowCount: 1 };
    });
    const response = await POST(requestFor({ order_id: 'order-1' }));
    expect(response.status).toBe(200);
    expect(client.query).toHaveBeenCalledWith(expect.stringContaining('order_delivered'), ['order-1', 'staff-1']);
    expect(client.query).toHaveBeenCalledWith('COMMIT');
  });

  it('rejects delivery when the order is not ready', async () => {
    client.query.mockImplementation(async (sql: string) => sql.includes("UPDATE orders o SET status = 'delivered'")
      ? { rows: [], rowCount: 0 }
      : { rows: [], rowCount: 1 });
    const response = await POST(requestFor({ order_id: 'order-1' }));
    expect(response.status).toBe(409);
    expect(client.query).toHaveBeenCalledWith('ROLLBACK');
  });

  it('rejects a ready order owned by another waiter and rolls back', async () => {
    client.query.mockImplementation(async (sql: string) => {
      if (sql.includes('SELECT session_id')) return { rows: [{ session_id: 'session-1' }], rowCount: 1 };
      if (sql.includes('SELECT assigned_waiter_id')) return { rows: [{ assigned_waiter_id: 'waiter-2' }], rowCount: 1 };
      if (sql.includes('SELECT o.id, s.waiter_id')) return { rows: [{ id: 'order-1', waiter_id: 'waiter-2' }], rowCount: 1 };
      return { rows: [], rowCount: 1 };
    });
    const response = await POST(requestFor({ order_id: 'order-1' }));
    expect(response.status).toBe(403);
    expect(client.query).toHaveBeenCalledWith('ROLLBACK');
    expect(client.query).not.toHaveBeenCalledWith(expect.stringContaining('UPDATE orders SET status'), expect.anything());
  });

  it('binds every lookup and mutation to the authenticated restaurant', async () => {
    requireRole.mockResolvedValue({ userId: 'staff-1', name: 'Waiter', role: 'waiter', restaurantId: 'restaurant-1' });
    client.query.mockImplementation(async (sql: string) => sql.includes("UPDATE orders SET status = 'delivered'")
      ? { rows: [{ id: 'order-1' }], rowCount: 1 }
      : { rows: [], rowCount: 1 });
    await POST(requestFor({ order_id: 'order-1' }));
    for (const [sql, params] of client.query.mock.calls) {
      if (typeof sql === 'string' && /orders|tables|order_items/.test(sql)) expect(params).toContain('restaurant-1');
    }
  });

  it('rolls back when the delivery transaction fails after readiness checks', async () => {
    client.query.mockImplementation(async (sql: string) => {
      if (sql.includes('SELECT session_id')) return { rows: [{ session_id: 'session-1' }], rowCount: 1 };
      if (sql.includes('SELECT assigned_waiter_id')) return { rows: [{ assigned_waiter_id: 'staff-1' }], rowCount: 1 };
      if (sql.includes('SELECT o.id, s.waiter_id')) return { rows: [{ id: 'order-1', waiter_id: 'staff-1' }], rowCount: 1 };
      if (sql.includes('UPDATE orders')) throw new Error('write failed');
      return { rows: [], rowCount: 1 };
    });
    const response = await POST(requestFor({ order_id: 'order-1' }));
    expect(response.status).toBe(500);
    expect(client.query).toHaveBeenCalledWith('ROLLBACK');
  });
});
