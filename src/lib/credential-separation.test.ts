import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { recordReservationArrivalByCode } from '@/lib/table-operations';

const restaurantId = '11111111-1111-4111-8111-111111111111';
const tableId = '22222222-2222-4222-8222-222222222222';
const reservationCode = 'RESERVE1';

describe('reservation/session credential separation', () => {
  it.each([
    ['another restaurant', '99999999-9999-4999-8999-999999999999'],
    ['another table', '55555555-5555-4555-8555-555555555555'],
    ['another reservation', 'OTHER-CODE'],
  ])('does not allow a reservation credential to cross %s', async (scope, value) => {
    const query = vi.fn(async (sql: string, params: unknown[]) => {
      expect(sql).toMatch(/r\.restaurant_id = \$1 AND rt\.table_id = \$2 AND r\.access_code = \$3/);
      expect(params).not.toEqual([restaurantId, tableId, reservationCode]);
      return { rowCount: 0, rows: [] };
    });
    await expect(recordReservationArrivalByCode({ query } as never,
      scope === 'another table' ? value : tableId,
      scope === 'another reservation' ? value : reservationCode,
      scope === 'another restaurant' ? value : restaurantId,
    )).rejects.toMatchObject({ code: 'RESERVATION_NOT_FOUND' });
    expect(query).toHaveBeenCalledTimes(1);
  });
});

describe('invalid access attempts', () => {
  it('defines a bounded attempt policy for repeated invalid access', () => {
    const migration = readFileSync(join(process.cwd(), 'supabase/migrations/20260825230535_add_reservation_session_credentials.sql'), 'utf8');
    expect(migration).toMatch(/CREATE TABLE IF NOT EXISTS table_access_attempts/i);
    expect(migration).toMatch(/attempt_count|rate.?limit|throttl/i);
  });
});
