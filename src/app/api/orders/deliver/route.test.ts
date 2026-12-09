import { beforeEach, describe, expect, it, vi } from 'vitest';

const { getPoolClient, requireRole } = vi.hoisted(() => ({
  getPoolClient: vi.fn(),
  requireRole: vi.fn(),
}));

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
  });

  it('requires a specific quantity, line, visit and revision before recording the delivery', async () => {
    const response = await POST(requestFor({ order_id: 'cdb85418-d012-4e87-a78f-7c652776bd61' }));
    expect(response.status).toBe(400);
    expect(getPoolClient).not.toHaveBeenCalled();
  });

  it('returns the authorization response before processing the delivery', async () => {
    requireRole.mockResolvedValue(new Response(null, { status: 403 }));
    expect((await POST(requestFor({}))).status).toBe(403);
    expect(getPoolClient).not.toHaveBeenCalled();
  });
});
