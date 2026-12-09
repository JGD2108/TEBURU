import { describe, expect, it, vi } from 'vitest';

const { getPoolClient, requireRole, closeGroups } = vi.hoisted(() => ({ getPoolClient: vi.fn(), requireRole: vi.fn(), closeGroups: vi.fn() }));
vi.mock('@/lib/db', () => ({ getPoolClient }));
vi.mock('@/lib/auth', () => ({ requireRole, isAuthorizationFailure: (value: unknown) => value instanceof Response }));
vi.mock('@/lib/session-closure', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/session-closure')>(), closeGroups,
}));

import { POST } from './route';
import { runOncePerTableGroup } from '@/lib/table-operations';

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
    closeGroups.mockRejectedValueOnce(new Error('injected persistence failure'));

    const response = await POST(new Request('http://localhost/api/table/operations', {
      method: 'POST', body: JSON.stringify({ action: 'force_close',
        table_id: '00000000-0000-4000-8000-000000000001',
        session_id: '00000000-0000-4000-8000-000000000002',
        operation_id: '00000000-0000-4000-8000-000000000003',
        reason: 'Cierre administrativo',
        pending_revision: '1', }),
    }));

    expect(response.status).toBe(500);
    expect(query.mock.calls.map(([sql]) => sql)).toContain('BEGIN');
    expect(query.mock.calls.map(([sql]) => sql)).toContain('ROLLBACK');
  });
});
