import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { StaffSession } from '@/lib/auth';

const { getPoolClient, requireRole, client } = vi.hoisted(() => {
  const client = { query: vi.fn(), release: vi.fn() };
  return { getPoolClient: vi.fn(), requireRole: vi.fn(), client };
});
vi.mock('@/lib/db', () => ({ getPoolClient }));
vi.mock('@/lib/auth', () => ({ requireRole, isAuthorizationFailure: (value: unknown) => value instanceof Response }));

import { POST } from './route';

const tableId = '00000000-0000-4000-8000-000000000001';
const sessionId = '00000000-0000-4000-8000-000000000002';
const waiter = {
  userId: '00000000-0000-4000-8000-000000000003',
  name: 'Waiter',
  role: 'waiter',
  restaurantId: '00000000-0000-4000-8000-000000000004',
  isPlatformAdmin: false,
} satisfies StaffSession;
const otherWaiterId = '00000000-0000-4000-8000-000000000005';

const operationId = '00000000-0000-4000-8000-000000000006';

const requestFor = () => new Request('http://localhost/api/table/checkout', {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ table_id: tableId, session_id: sessionId, assignment_revision: '1', operation_id: operationId }),
});

function mockOccupiedTable(assignedWaiterId: string, pendingItems: unknown[] = []) {
  client.query.mockImplementation(async (sql: string) => {
    if (sql.includes('FROM restaurants') || sql.includes('FROM staff')) return { rows: [{}], rowCount: 1 };
    if (sql.includes('FROM session_tables')) return { rows: [{ id: tableId }], rowCount: 1 };
    if (sql.includes('FROM tables') && sql.includes('FOR UPDATE')) {
      const table = {
        id: tableId,
        table_number: 1,
        status: 'occupied',
        current_session_id: sessionId,
        assigned_waiter_id: assignedWaiterId,
      };
      return { rows: [table], rowCount: 1 };
    }
    if (sql.includes('FROM sessions WHERE')) {
      return { rows: [{ id: sessionId, waiter_id: assignedWaiterId, status: 'active', pending_revision: '3', assignment_revision: '1' }], rowCount: 1 };
    }
    if (sql.includes('SELECT oi.id AS order_item_id')) return { rows: pendingItems, rowCount: pendingItems.length };
    return { rows: [], rowCount: 1 };
  });
}

describe('POST /api/table/checkout', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireRole.mockResolvedValue(waiter);
    getPoolClient.mockResolvedValue(client);
  });

  it('revokes every guest token while closing the table', async () => {
    mockOccupiedTable(waiter.userId);
    const response = await POST(requestFor());
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ success: true, data: { session_id: sessionId, table_ids: [tableId] } });
    expect(client.query).toHaveBeenCalledWith(expect.stringContaining('UPDATE guest_access_tokens'), [sessionId]);
    expect(client.query).toHaveBeenCalledWith('COMMIT');
  });

  it('returns the exact pending quantities and group when checkout is blocked', async () => {
    const pendingItems = [{ order_item_id: 'item-a', item_name: 'Arroz', pending_quantity: 2 }];
    mockOccupiedTable(waiter.userId, pendingItems);
    const response = await POST(requestFor());
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: 'PENDING_ITEMS', pending_items: pendingItems,
      closures: [{ session_id: sessionId, table_ids: [tableId], table_numbers: [1], pending_revision: '3', pending_items: pendingItems }],
    });
  });

  it('rejects a waiter who is not assigned to the table session', async () => {
    mockOccupiedTable(otherWaiterId);
    const response = await POST(requestFor());
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: 'FORBIDDEN' });
    expect(client.query).toHaveBeenCalledWith('ROLLBACK');
  });
});
