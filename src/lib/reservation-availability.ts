export type ReservationTable = { id: string; capacity: number; table_number?: number };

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
