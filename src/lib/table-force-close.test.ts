import { describe, expect, it, vi } from 'vitest';
import { recordTableOperation } from '@/lib/table-operations';

describe('forced table closure', () => {
  it('records a platform actor without violating the tenant staff foreign key', async () => {
    const client = { query: vi.fn().mockResolvedValue({ rows: [], rowCount: 1 }) };

    await recordTableOperation(client as never, {
      restaurantId: 'restaurant-1',
      actorId: 'platform-admin-1',
      operation: 'force_close',
      tableIds: ['table-1'],
      reason: 'Cierre administrativo',
    });

    const [sql, params] = client.query.mock.calls[0];
    expect(String(sql)).toContain('SELECT s.user_id FROM staff s WHERE s.user_id = $2 AND s.restaurant_id = $1');
    expect(JSON.parse(params[10])).toMatchObject({ authenticated_actor_user_id: 'platform-admin-1' });
  });
});
