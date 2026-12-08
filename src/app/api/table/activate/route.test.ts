import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextResponse } from 'next/server';
import type { StaffSession } from '@/lib/auth';

const { requireRole, getPoolClient, client } = vi.hoisted(() => {
  const client = { query: vi.fn(), release: vi.fn() };
  return { requireRole: vi.fn(), getPoolClient: vi.fn(), client };
});

vi.mock('@/lib/auth', () => ({
  requireRole,
  isAuthorizationFailure: (value: unknown) => value instanceof Response,
}));
vi.mock('@/lib/db', () => ({ getPoolClient }));

import { POST } from './route';

const tableIds = ['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002'];
const sessionId = '00000000-0000-4000-8000-000000000003';
const waiter = {
  userId: '00000000-0000-4000-8000-000000000004',
  name: 'Ada',
  role: 'waiter',
  restaurantId: '00000000-0000-4000-8000-000000000005',
  isPlatformAdmin: false,
} satisfies StaffSession;

const requestFor = () => new Request('http://localhost/api/table/activate', {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ table_ids: tableIds }),
});

describe('POST /api/table/activate', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireRole.mockResolvedValue(waiter);
    getPoolClient.mockResolvedValue(client);
  });

  it('activates every selected table in one transaction and returns one PIN', async () => {
    const tables = tableIds.map((id, index) => ({
      id,
      table_number: index + 4,
      status: 'available',
      current_session_id: null,
      assigned_waiter_id: waiter.userId,
    }));
    client.query.mockImplementation(async (sql: string) => {
      if (sql.includes('FROM tables WHERE') && sql.includes('FOR UPDATE')) return { rows: tables, rowCount: tables.length };
      if (sql.includes('FROM table_reservations')) return { rows: [], rowCount: 0 };
      if (sql.includes('INSERT INTO sessions')) return { rows: [{ id: sessionId }], rowCount: 1 };
      return { rows: [], rowCount: 1 };
    });
    const response = await POST(requestFor());
    expect(response.status).toBe(200);
    expect(client.query).toHaveBeenCalledWith('BEGIN');
    expect(client.query).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO session_tables'), [sessionId, tableIds[0], tableIds]);
    expect(client.query).toHaveBeenCalledWith('COMMIT');
    expect(await response.json()).toEqual({
      success: true,
      pin: expect.stringMatching(/^\d{6}$/),
      session_id: sessionId,
      tables: [{ id: tableIds[0], table_number: 4 }, { id: tableIds[1], table_number: 5 }],
    });
  });

  it('does not touch the database when the caller is unauthenticated', async () => {
    requireRole.mockResolvedValue(NextResponse.json({ error: 'Autenticación requerida' }, { status: 401 }));
    const response = await POST(requestFor());
    expect(response.status).toBe(401);
    expect(getPoolClient).not.toHaveBeenCalled();
  });
});
