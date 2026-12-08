import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { openReservationTables } from '@/lib/table-operations';

const restaurantId = '11111111-1111-4111-8111-111111111111';
const tableId = '22222222-2222-4222-8222-222222222222';
const sessionId = '33333333-3333-4333-8333-333333333333';
const reservationId = '44444444-4444-4444-8444-444444444444';
const reservationCode = 'RESERVE1';

function reservationClient() {
  const calls: unknown[][] = [];
  const client = {
    calls,
    query: vi.fn(async (sql: string, params?: unknown[]) => {
      calls.push([sql, params]);
      if (sql.includes('FROM table_reservations') && sql.includes('AS table_ids')) {
        const matches = params?.[0] === restaurantId && params?.[1] === tableId && params?.[2] === reservationCode;
        return matches ? { rowCount: 1, rows: [{ id: reservationId, table_ids: [tableId] }] } : { rowCount: 0, rows: [] };
      }
      if (sql.includes('FROM tables') && sql.includes('FOR UPDATE')) {
        return { rowCount: 1, rows: [{ id: tableId, table_number: 7, status: 'available', current_session_id: null, assigned_waiter_id: null }] };
      }
      if (sql.includes('SELECT table_id FROM reservation_tables')) {
        return { rowCount: 1, rows: [{ table_id: tableId }] };
      }
      if (sql.includes('INSERT INTO sessions')) return { rowCount: 1, rows: [{ id: sessionId }] };
      return { rowCount: 1, rows: [] };
    }),
  };
  return client;
}

describe('reservation/session credential separation', () => {
  it('generates a session credential instead of copying the reservation credential', async () => {
    const client = reservationClient();

    await openReservationTables(client as never, tableId, reservationCode, restaurantId);

    const sessionInsert = client.calls.find(([sql]) => String(sql).includes('INSERT INTO sessions'));
    const sessionParams = sessionInsert?.[1] as unknown[];
    expect(sessionParams?.[2]).toEqual(expect.any(String));
    expect(sessionParams?.[2]).not.toBe(reservationCode);

    const tableUpdate = client.calls.find(([sql]) => String(sql).includes('UPDATE tables SET status ='));
    expect(String(tableUpdate?.[0])).not.toContain('access_code = $2');
  });

  it.each([
    ['another restaurant', '99999999-9999-4999-8999-999999999999'],
    ['another table', '55555555-5555-4555-8555-555555555555'],
    ['another reservation', 'OTHER-CODE'],
  ])('does not allow a reservation credential to cross %s', async (scope, value) => {
    const client = reservationClient();
    await expect(openReservationTables(client as never,
      scope === 'another table' ? value : tableId,
      scope === 'another reservation' ? value : reservationCode,
      scope === 'another restaurant' ? value : restaurantId,
    )).rejects.toMatchObject({ code: 'RESERVATION_NOT_FOUND' });
  });
});

describe('invalid access attempts', () => {
  it('defines a bounded attempt policy for repeated invalid access', () => {
    const migration = readFileSync(join(process.cwd(), 'supabase/migrations/20260825230535_add_reservation_session_credentials.sql'), 'utf8');
    expect(migration).toMatch(/CREATE TABLE IF NOT EXISTS table_access_attempts/i);
    expect(migration).toMatch(/attempt_count|rate.?limit|throttl/i);
  });
});
