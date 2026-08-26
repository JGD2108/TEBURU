import { describe, expect, it, vi } from 'vitest';
import { assignGroup, openTables } from '@/lib/table-operations';

const waiter = { userId: 'waiter-a', name: 'Ada', restaurantId: 'restaurant-a', role: 'waiter' as const, isPlatformAdmin: false };
const admin = { ...waiter, role: 'admin' as const };

function clientWith(results: any[]) {
  const query = vi.fn();
  for (const value of results) query.mockResolvedValueOnce({ rows: value, rowCount: value.length });
  return { query };
}

describe('table operations contracts', () => {
  it('keeps assignment tenant-scoped and updates the whole active group', async () => {
    const client = clientWith([[{ id: 'table-a', table_number: 1, status: 'available', current_session_id: 'session-a', assigned_waiter_id: null }, { id: 'table-b', table_number: 2, status: 'available', current_session_id: 'session-a', assigned_waiter_id: null }], [{ id: 'session-a', waiter_id: null, code: '123456' }], [], []]);
    const result = await assignGroup(client as never, waiter, 'table-a', waiter.userId);
    expect(result.table_ids).toEqual(['table-a', 'table-b']);
    expect(client.query.mock.calls.some(([sql]) => typeof sql === 'string' && sql.includes('UPDATE tables SET assigned_waiter_id'))).toBe(true);
    expect(client.query.mock.calls.some(([sql]) => typeof sql === 'string' && sql.includes('UPDATE sessions SET waiter_id'))).toBe(true);
  });

  it('rejects a group owned by another waiter without mutating it', async () => {
    const client = clientWith([[{ id: 'table-a', table_number: 1, status: 'available', current_session_id: null, assigned_waiter_id: 'waiter-b' }]]);
    await expect(assignGroup(client as never, waiter, 'table-a', waiter.userId)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(client.query).toHaveBeenCalledTimes(1);
  });

  it('allows a waiter to remove their own assignment', async () => {
    const client = clientWith([[{ id: 'table-a', table_number: 1, status: 'available', current_session_id: null, assigned_waiter_id: 'waiter-a' }], [], []]);
    const result = await assignGroup(client as never, waiter, 'table-a', null);
    expect(result.waiter_id).toBeNull();
    expect(client.query.mock.calls.some(([sql, params]) => typeof sql === 'string' && sql.includes('UPDATE tables') && params?.[0] === null)).toBe(true);
  });

  it('rejects tables from another tenant before mutation', async () => {
    const client = clientWith([[]]);
    await expect(assignGroup(client as never, admin, 'table-from-b', null)).rejects.toMatchObject({ code: 'TABLE_NOT_FOUND' });
    expect(client.query).toHaveBeenCalledTimes(1);
  });

  it('normalizes a platform administrator actor in assignment notifications', async () => {
    const platformAdmin = { ...admin, userId: 'platform-admin-a', isPlatformAdmin: true };
    const client = clientWith([
      [{ id: 'table-a', table_number: 1, status: 'available', current_session_id: null, assigned_waiter_id: 'waiter-old' }],
      [{ '?column?': 1 }],
      [],
      [],
      [],
    ]);

    await assignGroup(client as never, platformAdmin, 'table-a', 'waiter-new');

    const notification = client.query.mock.calls.find(([sql]) => typeof sql === 'string' && sql.includes('INSERT INTO table_assignment_notifications'));
    expect(notification?.[0]).toContain('SELECT s.user_id FROM staff s WHERE s.user_id = $3 AND s.restaurant_id = $1');
  });

  it('requires compatible ownership when opening a group', async () => {
    const client = clientWith([[{ id: 'table-a', table_number: 1, status: 'available', current_session_id: null, assigned_waiter_id: 'waiter-a' }, { id: 'table-b', table_number: 2, status: 'available', current_session_id: null, assigned_waiter_id: 'waiter-b' }], []]);
    await expect(openTables(client as never, admin, ['table-a', 'table-b'], 'staff')).rejects.toMatchObject({ code: 'GROUP_CONFLICT' });
  });

  it('prevents a waiter from opening another waiter’s table', async () => {
    const client = clientWith([[{ id: 'table-a', table_number: 1, status: 'available', current_session_id: null, assigned_waiter_id: 'waiter-b' }], []]);
    await expect(openTables(client as never, waiter, ['table-a'], 'staff')).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('rejects a reserved table during its active reservation window', async () => {
    const client = clientWith([[{ id: 'table-a', table_number: 1, status: 'available', current_session_id: null, assigned_waiter_id: null }], [{ '?column?': 1 }]]);
    await expect(openTables(client as never, admin, ['table-a'], 'staff')).rejects.toMatchObject({ code: 'RESERVATION_ACTIVE' });
  });
});
