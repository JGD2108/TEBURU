import { beforeEach, describe, expect, it, vi } from 'vitest';

const { getPoolClient, requireRole } = vi.hoisted(() => ({ getPoolClient: vi.fn(), requireRole: vi.fn() }));
vi.mock('@/lib/db', () => ({ getPoolClient }));
vi.mock('@/lib/auth', () => ({ requireRole, isAuthorizationFailure: (value: unknown) => value instanceof Response }));

import { POST } from './route';

const operationId = '6aba98cd-0269-43b4-80ca-1ea6c871fcaa';
const target = { item_id: '5a12df13-e7b5-4659-ae2d-5aad603c0daf', session_id: '85bfb22d-f6ba-4cb7-86c0-f9a889b114f7', version: 0 };
const requestFor = (body: unknown) => new Request('http://localhost/api/kds/bulk', {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
});

describe('POST /api/kds/bulk', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireRole.mockResolvedValue({ userId: 'staff-1', name: 'Kitchen', role: 'kitchen', restaurantId: 'restaurant-1' });
  });

  it('rejects a batch that lists one line twice', async () => {
    expect((await POST(requestFor({ status: 'preparing', operation_id: operationId, items: [target, target] }))).status).toBe(400);
    expect(getPoolClient).not.toHaveBeenCalled();
  });
});
