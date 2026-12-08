import { describe, expect, it, vi } from 'vitest';
import { closeGroup, recordTableOperation } from '@/lib/table-operations';

const staff = { userId: 'admin-1', restaurantId: 'restaurant-1', role: 'admin' as const };
const table = { id: 'table-1', table_number: 1, status: 'occupied', current_session_id: 'session-1', assigned_waiter_id: 'admin-1' };
const session = { id: 'session-1', waiter_id: 'admin-1', code: '123456' };

function clientFor(pending: Array<{ id: string }>) {
  return {
    query: vi.fn(async (sql: string) => {
      if (sql.includes('FROM tables t') && sql.includes('FOR UPDATE')) return { rows: [table], rowCount: 1 };
      if (sql.includes('FROM sessions WHERE')) return { rows: [session], rowCount: 1 };
      if (sql.includes('SELECT oi.id AS order_item_id')) return { rows: pending.map((item) => ({ order_item_id: item.id, item_name: 'Platillo', pending_quantity: 1 })), rowCount: pending.length };
      return { rows: [], rowCount: 1 };
    }),
  };
}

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

  it('delivers approved items and closes the session in one service operation', async () => {
    const client = clientFor([{ id: 'item-1' }]);

    await expect(closeGroup(client as never, staff as never, table.id, true, 'Cierre administrativo', ['item-1'])).resolves.toMatchObject({ session_id: session.id, force_closed: true });
    expect(client.query.mock.calls.some(([sql]) => String(sql).includes('UPDATE order_items SET delivered_at'))).toBe(true);
    expect(client.query.mock.calls.some(([sql]) => String(sql).includes("UPDATE orders SET status = 'delivered'"))).toBe(true);
    expect(client.query.mock.calls.some(([sql]) => String(sql).includes("UPDATE sessions SET status = 'closed'"))).toBe(true);
    expect(client.query.mock.calls.some(([sql]) => String(sql).includes("UPDATE tables SET status = 'available'"))).toBe(true);
  });

  it('requires every pending item to be approved before changing state', async () => {
    const client = clientFor([{ id: 'item-1' }, { id: 'item-2' }]);

    await expect(closeGroup(client as never, staff as never, table.id, true, 'Cierre administrativo', ['item-1'])).rejects.toMatchObject({ code: 'FORCE_CLOSE_APPROVAL_REQUIRED' });
    expect(client.query.mock.calls.some(([sql]) => String(sql).includes('UPDATE order_items SET delivered_at'))).toBe(false);
  });

  it('rejects a waiter attempting a forced close before any order changes', async () => {
    const client = clientFor([{ id: 'item-1' }]);
    const waiter = { ...staff, userId: 'waiter-2', role: 'waiter' as const };

    await expect(closeGroup(client as never, waiter as never, table.id, true, 'Cierre administrativo', ['item-1'])).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(client.query.mock.calls.some(([sql]) => String(sql).includes('SELECT oi.id AS order_item_id'))).toBe(false);
  });
});
