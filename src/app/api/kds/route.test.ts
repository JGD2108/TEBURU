import { afterEach, describe, expect, it, vi } from 'vitest';

const { query, requireRole } = vi.hoisted(() => ({ query: vi.fn(), requireRole: vi.fn() }));
vi.mock('@/lib/db', () => ({ query }));
vi.mock('@/lib/auth', () => ({ requireRole, isAuthorizationFailure: (value: unknown) => value instanceof Response }));

import { GET } from './route';

describe('GET /api/kds', () => {
  afterEach(() => vi.clearAllMocks());

  it('rejects unauthorized kitchen-board access', async () => {
    requireRole.mockResolvedValue(new Response(null, { status: 403 }));
    expect((await GET(new Request('http://localhost/api/kds'))).status).toBe(403);
    expect(query).not.toHaveBeenCalled();
  });

  it('scopes the board to the current restaurant and preserves ready items', async () => {
    requireRole.mockResolvedValue({ restaurantId: 'restaurant-1', role: 'kitchen', userId: 'kitchen-1' });
    query.mockResolvedValue({ rows: [{ item_id: 'item-1', status: 'ready', item_name: 'Sopa', table_number: 4 }], rowCount: 1 });
    const response = await GET(new Request('http://localhost/api/kds'));
    expect(response.status).toBe(200);
    expect((await response.json()).data[0]).toMatchObject({ item_id: 'item-1', status: 'ready' });
    expect(query).toHaveBeenCalledWith(expect.stringContaining('oi.restaurant_id = $1'), ['restaurant-1']);
  });
});
