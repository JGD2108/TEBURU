import { beforeEach, describe, expect, it, vi } from 'vitest';

const { query, requireGuestVisit, requireRole } = vi.hoisted(() => ({
  query: vi.fn(), requireGuestVisit: vi.fn(), requireRole: vi.fn(),
}));

vi.mock('@/lib/db', () => ({ query }));
vi.mock('@/lib/guest-session', () => ({
  requireGuestVisit,
  isGuestFailure: (value: unknown) => value instanceof Response,
}));
vi.mock('@/lib/auth', () => ({
  requireRole,
  isAuthorizationFailure: (value: unknown) => value instanceof Response,
}));

import { GET as getTableOrders } from '../table/orders/route';
import { GET as getSalon } from '../salon/route';
import { GET as getHistory } from '../history/route';
import { GET as getKds } from '../kds/route';

describe('order read routes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    query.mockResolvedValue({ rows: [], rowCount: 0 });
    requireGuestVisit.mockResolvedValue({ sessionId: 'session-1', guestId: 'guest-1' });
    requireRole.mockResolvedValue({ userId: 'staff-1', name: 'Staff', role: 'admin', restaurantId: 'restaurant-1' });
  });

  it('returns the normalized snapshot name to a table session while retaining a catalog fallback', async () => {
    query.mockResolvedValueOnce({
      rows: [
        { user: 'Ana', item_name: 'Arroz', is_own: true },
        { user: 'Ana', item_name: 'Sopa', is_own: false },
      ],
      rowCount: 2,
    });
    const response = await getTableOrders(new Request('http://localhost/api/table/orders'));
    expect(response.status).toBe(200);
    const [sql, params] = query.mock.calls[0];
    expect(sql).toContain('AS item_name');
    expect(sql).toContain("NULLIF(oi.item_name, '')");
    expect(sql).toContain('mi.restaurant_id = s.restaurant_id');
    expect(sql).toContain('o.user_id = $2 AS is_own');
    expect(params).toEqual(['session-1', 'guest-1']);
    expect(await response.json()).toEqual({ data: [
      { user: 'Ana', item_name: 'Arroz', is_own: true },
      { user: 'Ana', item_name: 'Sopa', is_own: false },
    ] });
  });

  it.each([
    ['salon', getSalon, 'http://localhost/api/salon'],
    ['history', getHistory, 'http://localhost/api/history'],
    ['kds', getKds, 'http://localhost/api/kds'],
  ])('keeps %s reads within the authenticated restaurant and exposes item_name', async (_name, handler, url) => {
    const response = await handler(new Request(url));
    expect(response.status).toBe(200);
    const [sql, params] = query.mock.calls[0];
    expect(sql).toContain('item_name');
    expect(sql).toContain('restaurant_id');
    expect(params).toContain('restaurant-1');
  });

  it('returns historical names even when the current catalog no longer resolves the item', async () => {
    query.mockResolvedValueOnce({ rows: [{ item_name: 'Plato archivado', quantity: 2, status: 'ready' }], rowCount: 1 });

    const response = await getHistory(new Request('http://localhost/api/history'));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.data[0]).toMatchObject({ item_name: 'Plato archivado', quantity: 2, status: 'ready' });
  });

  it('returns the KDS ticket with dish, table, notes, priority and stations', async () => {
    query.mockResolvedValueOnce({ rows: [{
      item_name: 'Ramen histórico', table_number: 7, customer_name: 'Ana', quantity: 1,
      notes: 'sin cebolla', priority: 'urgent', status: 'pending', stations: [{ name: 'Plancha' }],
    }], rowCount: 1 });

    const response = await getKds(new Request('http://localhost/api/kds'));
    const body = await response.json();

    expect(body.data[0]).toMatchObject({ item_name: 'Ramen histórico', table_number: 7, customer_name: 'Ana', priority: 'urgent' });
    expect(body.data[0].stations).toEqual([{ name: 'Plancha' }]);
  });

  it('does not allow a staff read to escape its restaurant filter', async () => {
    await getKds(new Request('http://localhost/api/kds'));
    const [sql, params] = query.mock.calls[0];
    expect(sql).toContain('oi.restaurant_id = $1 AND o.restaurant_id = $1');
    expect(params).toEqual(['restaurant-1']);
  });
});
