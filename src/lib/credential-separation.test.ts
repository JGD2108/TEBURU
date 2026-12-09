import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { closeGroup } from '@/lib/table-operations';

const restaurantId = '11111111-1111-4111-8111-111111111111';
const tableId = '22222222-2222-4222-8222-222222222222';
const sessionId = '33333333-3333-4333-8333-333333333333';
describe('session credential lifecycle and invalid attempts', () => {
  it('invalidates the session credential when a session is closed', async () => {
    const client = {
      query: vi.fn()
        .mockResolvedValueOnce({ rowCount: 1, rows: [{ id: tableId, table_number: 7, status: 'occupied', current_session_id: sessionId, assigned_waiter_id: 'waiter-1' }] })
        .mockResolvedValueOnce({ rowCount: 1, rows: [{ id: sessionId, waiter_id: 'waiter-1', code: 'SESSION1' }] })
        .mockResolvedValue({ rowCount: 0, rows: [] }),
    };

    await closeGroup(client as never, { userId: 'waiter-1', role: 'waiter', restaurantId } as never, tableId, false);

    expect(client.query.mock.calls.some(([sql]) => String(sql).match(/UPDATE sessions SET .*session_credential_hash\s*=\s*NULL/i))).toBe(true);
  });

  it('defines a bounded attempt policy for repeated invalid access', () => {
    const migration = readFileSync(join(process.cwd(), 'supabase/migrations/20260825230535_add_reservation_session_credentials.sql'), 'utf8');
    expect(migration).toMatch(/CREATE TABLE IF NOT EXISTS table_access_attempts/i);
    expect(migration).toMatch(/attempt_count|rate.?limit|throttl/i);
  });
});
