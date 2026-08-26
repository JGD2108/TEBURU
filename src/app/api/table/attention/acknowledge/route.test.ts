import { beforeEach, describe, expect, it, vi } from 'vitest';

const { requireRole, getPoolClient, client } = vi.hoisted(() => {
  const client = { query: vi.fn(), release: vi.fn() };
  return { requireRole: vi.fn(), getPoolClient: vi.fn().mockResolvedValue(client), client };
});
vi.mock('@/lib/auth', () => ({ requireRole, isAuthorizationFailure: (value: unknown) => value instanceof Response }));
vi.mock('@/lib/db', () => ({ getPoolClient }));

import { POST } from './route';

const request = () => new Request('http://localhost/api/table/attention/acknowledge', { method: 'POST', body: JSON.stringify({ table_id: '11111111-1111-4111-8111-111111111111' }) });
const activeTable = { current_session_id: 'session-1', assigned_waiter_id: 'waiter-1' };

describe('staff table attention acknowledgement', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    client.query.mockResolvedValue({ rows: [], rowCount: 1 });
  });

  it.each([
    [{ userId: 'waiter-1', role: 'waiter', restaurantId: 'restaurant-1', isPlatformAdmin: false }],
    [{ userId: 'admin-1', role: 'admin', restaurantId: 'restaurant-1', isPlatformAdmin: false }],
  ])('allows the assigned waiter or administrator to clear the active group', async (staff) => {
    requireRole.mockResolvedValue(staff);
    client.query.mockResolvedValueOnce({ rows: [], rowCount: 0 }).mockResolvedValueOnce({ rows: [activeTable], rowCount: 1 }).mockResolvedValue({ rows: [], rowCount: 1 });

    const response = await POST(request());

    expect(response.status).toBe(200);
    expect(client.query).toHaveBeenCalledWith(expect.stringContaining('UPDATE tables SET needs_attention = false'), ['restaurant-1', 'session-1']);
  });

  it('rejects a waiter assigned to another table without clearing attention', async () => {
    requireRole.mockResolvedValue({ userId: 'waiter-2', role: 'waiter', restaurantId: 'restaurant-1', isPlatformAdmin: false });
    client.query.mockResolvedValueOnce({ rows: [], rowCount: 0 }).mockResolvedValueOnce({ rows: [activeTable], rowCount: 1 });

    const response = await POST(request());

    expect(response.status).toBe(403);
    expect(client.query.mock.calls.some(([sql]) => String(sql).includes('UPDATE tables SET needs_attention = false'))).toBe(false);
  });

  it('does not find a table from another restaurant', async () => {
    requireRole.mockResolvedValue({ userId: 'admin-1', role: 'admin', restaurantId: 'restaurant-1', isPlatformAdmin: false });
    client.query.mockResolvedValueOnce({ rows: [], rowCount: 0 }).mockResolvedValueOnce({ rows: [], rowCount: 0 });

    const response = await POST(request());

    expect(response.status).toBe(404);
    expect(client.query).toHaveBeenCalledWith(expect.stringContaining('restaurant_id = $2'), ['11111111-1111-4111-8111-111111111111', 'restaurant-1']);
  });
});
