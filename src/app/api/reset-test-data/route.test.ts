import { beforeEach, describe, expect, it, vi } from 'vitest';
const { requirePlatformRestaurantScope, getPoolClient } = vi.hoisted(() => ({ requirePlatformRestaurantScope: vi.fn(), getPoolClient: vi.fn() }));
vi.mock('@/lib/auth', () => ({ requirePlatformRestaurantScope, isAuthorizationFailure: (value: unknown) => value instanceof Response }));
vi.mock('@/lib/db', () => ({ getPoolClient }));

import { POST } from './route';

const request = () => new Request('http://localhost/api/reset-test-data', { method: 'POST' });

describe('POST /api/reset-test-data', () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it('rejects a restaurant administrator without opening a database transaction', async () => {
    requirePlatformRestaurantScope.mockResolvedValue(new Response('forbidden', { status: 403 }));
    const response = await POST(request());
    expect(response.status).toBe(403);
    expect(getPoolClient).not.toHaveBeenCalled();
  });

  it('rolls back after a failed operational delete', async () => {
    requirePlatformRestaurantScope.mockResolvedValue({ userId: 'platform', role: 'admin', restaurantId: 'r1', isPlatformAdmin: true });
    const client = { query: vi.fn(), release: vi.fn() };
    let calls = 0;
    client.query.mockImplementation(async () => {
      calls += 1;
      if (calls === 2) throw new Error('reservation delete failed');
      return {};
    });
    getPoolClient.mockResolvedValue(client);
    const response = await POST(request());
    expect(response.status).toBe(500);
    expect(client.query).toHaveBeenCalledWith('BEGIN');
    expect(client.query).toHaveBeenCalledWith('ROLLBACK');
    expect(client.query).not.toHaveBeenCalledWith('COMMIT');
    expect(client.release).toHaveBeenCalled();
  });

  it('resets only the selected restaurant and preserves structural tables', async () => {
    requirePlatformRestaurantScope.mockResolvedValue({ userId: 'platform', role: 'admin', restaurantId: 'r1', isPlatformAdmin: true });
    const client = { query: vi.fn().mockResolvedValue({}), release: vi.fn() };
    getPoolClient.mockResolvedValue(client);
    const response = await POST(request());
    expect(response.status).toBe(200);
    for (const [, params] of client.query.mock.calls) {
      if (Array.isArray(params)) expect(params).toContain('r1');
    }
    expect(client.query.mock.calls.some(([sql]) => String(sql).includes('DELETE FROM restaurants'))).toBe(false);
    expect(client.query.mock.calls.some(([sql]) => String(sql).includes('UPDATE tables'))).toBe(true);
    expect(client.query).toHaveBeenCalledWith('COMMIT');
  });
});
