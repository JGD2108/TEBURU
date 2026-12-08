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

const requestFor = () => new Request('http://localhost/api/table/checkout', {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ table_id: tableId }),
});

function mockOccupiedTable(assignedWaiterId: string) {
  client.query.mockImplementation(async (sql: string) => {
    if (sql.includes('FROM tables t') && sql.includes('FOR UPDATE')) {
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
      return { rows: [{ id: sessionId, waiter_id: assignedWaiterId, code: 'session-reference' }], rowCount: 1 };
    }
    if (sql.includes('SELECT oi.id FROM order_items')) return { rows: [], rowCount: 0 };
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

  it('rejects a waiter who is not assigned to the table session', async () => {
    mockOccupiedTable(otherWaiterId);
    const response = await POST(requestFor());
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: 'FORBIDDEN' });
    expect(client.query).toHaveBeenCalledWith('ROLLBACK');
  });
});
