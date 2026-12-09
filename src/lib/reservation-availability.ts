import type { PoolClient } from 'pg';

﻿export type ReservationTable = { id: string; capacity: number; table_number?: number };

// Bounded dynamic programming avoids exponential work as the room grows.
export function chooseReservationTables<T extends ReservationTable>(tables: T[], partySize: number): T[] | null {
  const choices = new Map<number, T[]>([[0, []]]);
  for (const table of tables) {
    for (const [capacity, selected] of [...choices.entries()]) {
      if (selected.length >= 20) continue;
      const total = Math.min(200, capacity + table.capacity);
      const candidate = [...selected, table];
      const previous = choices.get(total);
      if (!previous || candidate.length < previous.length) choices.set(total, candidate);
    }
  }
  return [...choices.entries()].filter(([capacity]) => capacity >= partySize)
    .sort(([a, aa], [b, bb]) => a - b || aa.length - bb.length)[0]?.[1] ?? null;
}

// Shared by public proposals and staff confirmation. The caller locks tables
// before calling this when it will commit a booking.
export async function reservedTableIds(client: PoolClient, restaurantId: string, ids: string[], startsAt: Date, endsAt: Date, excludeId?: string): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const result = await client.query<{ table_id: string }>(`SELECT DISTINCT rt.table_id FROM table_reservations r
    JOIN reservation_tables rt ON rt.reservation_id = r.id
    LEFT JOIN restaurant_settings s ON s.restaurant_id = r.restaurant_id
    WHERE r.restaurant_id = $1 AND rt.table_id = ANY($2::uuid[])
      AND r.status IN ('pending','confirmed','arrived')
      AND r.starts_at - COALESCE(s.reservation_early_open_minutes, 15) * interval '1 minute' < $3
      AND r.ends_at > $4::timestamptz - COALESCE(s.reservation_early_open_minutes, 15) * interval '1 minute'
      AND ($5::uuid IS NULL OR r.id <> $5::uuid)`, [restaurantId, ids, endsAt, startsAt, excludeId ?? null]);
  return new Set(result.rows.map(row => row.table_id));
}
