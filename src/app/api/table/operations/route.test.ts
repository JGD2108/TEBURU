import { describe, expect, it, vi } from 'vitest';

const { getPoolClient, requireRole, closeGroup } = vi.hoisted(() => ({ getPoolClient: vi.fn(), requireRole: vi.fn(), closeGroup: vi.fn() }));
vi.mock('@/lib/db', () => ({ getPoolClient }));
vi.mock('@/lib/auth', () => ({ requireRole, isAuthorizationFailure: (value: unknown) => value instanceof Response }));
vi.mock('@/lib/table-operations', () => ({
  assignGroup: vi.fn(), closeGroup, openTables: vi.fn(), parseUuid: vi.fn((value) => value), parseUuidList: vi.fn((value) => value), regenerateCode: vi.fn(),
}));

import { POST, runOncePerTableGroup } from './route';

describe('table operation group execution', () => {
  it('runs a grouped-table operation only once for the shared session', async () => {
    const operation = vi.fn().mockResolvedValue({ table_ids: ['table-a', 'table-b'] });

    await expect(runOncePerTableGroup(['table-a', 'table-b'], operation)).resolves.toEqual([{ table_ids: ['table-a', 'table-b'] }]);
    expect(operation).toHaveBeenCalledTimes(1);
    expect(operation).toHaveBeenCalledWith('table-a');
  });

  it('processes separate groups serially', async () => {
    const sequence: string[] = [];
    const operation = vi.fn(async (tableId: string) => {
      sequence.push(`start:${tableId}`);
      await Promise.resolve();
      sequence.push(`end:${tableId}`);
      return { table_ids: [tableId] };
    });

    await runOncePerTableGroup(['table-a', 'table-b'], operation);
    expect(sequence).toEqual(['start:table-a', 'end:table-a', 'start:table-b', 'end:table-b']);
  });

  it('rolls back a forced close when its persistence operation fails', async () => {
    const query = vi.fn().mockResolvedValue({ rows: [], rowCount: 0 });
    getPoolClient.mockResolvedValue({ query, release: vi.fn() });
    requireRole.mockResolvedValue({ userId: 'admin-1', restaurantId: 'restaurant-1', role: 'admin' });
    closeGroup.mockRejectedValueOnce(new Error('injected persistence failure'));

    const response = await POST(new Request('http://localhost/api/table/operations', {
      method: 'POST', body: JSON.stringify({ action: 'force_close', table_ids: ['table-a'], reason: 'Cierre administrativo', approved_order_item_ids: ['item-a'] }),
    }));

    expect(response.status).toBe(500);
    expect(query.mock.calls.map(([sql]) => sql)).toContain('BEGIN');
    expect(query.mock.calls.map(([sql]) => sql)).toContain('ROLLBACK');
  });
});
