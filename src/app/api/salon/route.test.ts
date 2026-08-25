import { afterEach, describe, expect, it, vi } from 'vitest';

const { query, requireRole } = vi.hoisted(() => ({ query: vi.fn(), requireRole: vi.fn() }));
vi.mock('@/lib/db', () => ({ query }));
vi.mock('@/lib/auth', () => ({ requireRole, isAuthorizationFailure: (value: unknown) => value instanceof Response }));

import { GET } from './route';

describe('GET /api/salon', () => {
  afterEach(() => vi.clearAllMocks());

  it('hides detailed tickets on foreign tables from a waiter while keeping alert ownership scoped', async () => {
    requireRole.mockResolvedValue({ userId: 'waiter-1', name: 'Waiter', role: 'waiter', restaurantId: 'restaurant-1' });
    query.mockResolvedValue({ rows: [] });

    const response = await GET(new Request('http://localhost/api/salon'));

    expect(response.status).toBe(200);
    expect(query).toHaveBeenNthCalledWith(1, expect.stringContaining("WHEN $3 = 'admin' OR t.assigned_waiter_id = $1"), ['waiter-1', 'restaurant-1', 'waiter']);
    expect(query).toHaveBeenNthCalledWith(2, expect.stringContaining("$3 = 'admin' OR COALESCE(responsible_table.assigned_waiter_id, s.waiter_id) = $1"), ['waiter-1', 'restaurant-1', 'waiter']);
  });

  it('keeps detailed tickets and ready-item alerts available to an administrator', async () => {
    requireRole.mockResolvedValue({ userId: 'admin-1', name: 'Admin', role: 'admin', restaurantId: 'restaurant-1' });
    query.mockResolvedValue({ rows: [] });

    const response = await GET(new Request('http://localhost/api/salon'));

    expect(response.status).toBe(200);
    expect(query).toHaveBeenNthCalledWith(1, expect.stringContaining("WHEN $3 = 'admin' OR t.assigned_waiter_id = $1"), ['admin-1', 'restaurant-1', 'admin']);
    expect(query).toHaveBeenNthCalledWith(2, expect.stringContaining("$3 = 'admin' OR COALESCE(responsible_table.assigned_waiter_id, s.waiter_id) = $1"), ['admin-1', 'restaurant-1', 'admin']);
  });
});
