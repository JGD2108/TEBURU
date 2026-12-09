import { beforeEach, describe, expect, it, vi } from 'vitest';

const { getPoolClient, requireGuestSession, client } = vi.hoisted(() => {
  const client = { query: vi.fn(), release: vi.fn() };
  return { getPoolClient: vi.fn().mockResolvedValue(client), requireGuestSession: vi.fn(), client };
});

vi.mock('@/lib/db', () => ({ getPoolClient }));
vi.mock('@/lib/guest-session', () => ({
  requireGuestSession,
  isGuestFailure: (value: unknown) => value instanceof Response,
}));

import { POST } from './route';

const sessionId = '00000000-0000-4000-8000-000000000001';
const operationId = '00000000-0000-4000-8000-000000000002';

const requestFor = (items: unknown) => new Request('http://localhost/api/order/create', {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ session_id: sessionId, operation_id: operationId, items }),
});

describe('POST /api/order/create', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireGuestSession.mockResolvedValue({ sessionId, restaurantId: 'restaurant-1', guestId: 'guest-1' });
    getPoolClient.mockResolvedValue(client);
  });

  it('snapshots the validated restaurant menu name with price, course, quantity and notes', async () => {
    client.query.mockImplementation(async (sql: string) => {
      if (sql.includes('FROM tables')) return { rows: [{ id: 'table-1', current_session_id: sessionId }], rowCount: 1 };
      if (sql.includes('FROM sessions')) return { rows: [{ id: sessionId, status: 'active' }], rowCount: 1 };
      if (sql.includes('INSERT INTO orders')) return { rows: [{ id: 'order-1' }], rowCount: 1 };
      if (sql.includes('SELECT mi.id, mi.price, mi.name')) return { rows: [{ id: 'menu-1', price: '12.50', name: 'Ramen histórico', service_course_id: 'course-1', service_course_name: 'Fuertes', service_course_order: 2 }], rowCount: 1 };
      return { rows: [], rowCount: 1 };
    });

    const response = await POST(requestFor([{ menu_item_id: 'menu-1', qty: 2, notes: 'sin cebolla' }]));

    expect(response.status).toBe(200);
    expect(client.query).toHaveBeenCalledWith(
      expect.stringContaining('item_name'),
      ['restaurant-1', 'order-1', 'menu-1', 'Ramen histórico', 2, 'sin cebolla', '12.50', 'course-1', 'Fuertes', 2]
    );
    expect(client.query).toHaveBeenCalledWith(expect.stringContaining('restaurant_id = $1'), ['restaurant-1', ['menu-1']]);
    expect(client.query).toHaveBeenCalledWith('COMMIT');
  });

  it('rejects malformed lines before opening a transaction', async () => {
    const response = await POST(requestFor([{ menu_item_id: 'menu-1', qty: 0 }]));
    expect(response.status).toBe(400);
    expect(getPoolClient).not.toHaveBeenCalled();
  });

  it('rolls back when a menu item is changed or disabled before confirmation', async () => {
    client.query.mockImplementation(async (sql: string) => {
      if (sql.includes('FROM tables')) return { rows: [{ id: 'table-1', current_session_id: sessionId }], rowCount: 1 };
      if (sql.includes('FROM sessions')) return { rows: [{ id: sessionId, status: 'active' }], rowCount: 1 };
      if (sql.includes('INSERT INTO orders')) return { rows: [{ id: 'order-1' }], rowCount: 1 };
      if (sql.includes('SELECT mi.id, mi.price, mi.name')) return { rows: [], rowCount: 0 };
      return { rows: [], rowCount: 1 };
    });

    const response = await POST(requestFor([{ menu_item_id: 'menu-1', qty: 1 }]));

    expect(response.status).toBe(500);
    expect(client.query).toHaveBeenCalledWith('ROLLBACK');
    expect(client.query).not.toHaveBeenCalledWith(expect.stringContaining('INSERT INTO order_items'), expect.anything());
    expect(client.release).toHaveBeenCalled();
  });
});
