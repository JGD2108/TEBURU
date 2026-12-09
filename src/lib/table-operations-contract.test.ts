import { describe, expect, it, vi } from 'vitest';
import { assignGroup, changeReservationStatus, openTables } from '@/lib/table-operations';

const waiter = { userId: 'waiter-a', name: 'Ada', restaurantId: 'restaurant-a', role: 'waiter' as const, isPlatformAdmin: false };
const admin = { ...waiter, role: 'admin' as const };

function clientWith(results: any[]) {
  const query = vi.fn();
  for (const value of results) query.mockResolvedValueOnce({ rows: value, rowCount: value.length });
  return { query };
}

describe('table operations contracts', () => {
  it('does not close an unrelated active session when cancelling a reservation', async () => {
    const client = clientWith([[{ id: '11111111-1111-1111-1111-111111111111', status: 'confirmed', table_ids: ['table-a'] }], [{ status: 'cancelled' }], [{ id: 'unrelated-session' }], [], [], [], []]);
    await changeReservationStatus(client as never, admin, '11111111-1111-1111-1111-111111111111', 'cancel');
    expect(client.query.mock.calls.some(([sql]) => typeof sql === 'string' && sql.includes('UPDATE sessions SET status'))).toBe(false);
  });

  it('does not mark an arrived group as absent', async () => {
    const client = clientWith([[{ id: '11111111-1111-1111-1111-111111111111', status: 'arrived', table_ids: ['table-a'] }]]);
    await expect(changeReservationStatus(client as never, admin, '11111111-1111-1111-1111-111111111111', 'no_show')).rejects.toMatchObject({ code: 'RESERVATION_STATE_INVALID' });
  });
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

it('rejects a staff reservation when the selected tables do not fit the group', async () => {
  const { createOrUpdateReservation } = await import('@/lib/table-operations');
  const client = clientWith([[{ reservation_duration_minutes: 90 }], [{ id: '11111111-1111-1111-1111-111111111111', capacity: 2 }]]);
  await expect(createOrUpdateReservation(client as never, admin, { customer_name: 'Ana', customer_contact: '123', party_size: 3, starts_at: '2030-01-01T18:00:00Z', ends_at: '2030-01-01T19:00:00Z', table_ids: ['11111111-1111-1111-1111-111111111111'] })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
});


it('only rejects a pending reservation and leaves unrelated sessions untouched', async () => {
  const id = '11111111-1111-1111-1111-111111111111';
  const pending = clientWith([[{ id, status: 'pending', table_ids: ['table-a'] }], [{ status: 'cancelled' }], []]);
  await changeReservationStatus(pending as never, admin, id, 'reject');
  expect(pending.query.mock.calls.some(([sql]) => typeof sql === 'string' && sql.includes('UPDATE sessions'))).toBe(false);
  const confirmed = clientWith([[{ id, status: 'confirmed', table_ids: ['table-a'] }]]);
  await expect(changeReservationStatus(confirmed as never, admin, id, 'reject')).rejects.toMatchObject({ code: 'RESERVATION_STATE_INVALID' });
});

it('prevents a waiter from reassigning a reservation belonging to someone else', async () => {
  const { createOrUpdateReservation } = await import('@/lib/table-operations');
  const client = clientWith([[{ reservation_duration_minutes: 90 }], [], [{ status: 'pending', table_ids: ['22222222-2222-2222-2222-222222222222'] }], []]);
  await expect(createOrUpdateReservation(client as never, waiter, { customer_name: 'Ana', party_size: 2, starts_at: '2099-01-01T18:00:00Z', ends_at: '2099-01-01T19:00:00Z', table_ids: ['11111111-1111-1111-1111-111111111111'] }, '33333333-3333-3333-3333-333333333333')).rejects.toMatchObject({ code: 'FORBIDDEN' });
});
