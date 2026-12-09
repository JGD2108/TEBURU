import { describe, expect, it } from 'vitest';
import { chooseReservationTables } from './reservation-availability';

describe('reservation table proposal', () => {
  it('combines available tables and minimizes unused capacity', () => {
    expect(chooseReservationTables([{ id: 'a', capacity: 2 }, { id: 'b', capacity: 4 }, { id: 'c', capacity: 6 }], 5)?.map(t => t.id)).toEqual(['c']);
    expect(chooseReservationTables([{ id: 'a', capacity: 2 }, { id: 'b', capacity: 4 }], 5)?.map(t => t.id)).toEqual(['a', 'b']);
    expect(chooseReservationTables([{ id: 'a', capacity: 2 }], 3)).toBeNull();
  });
});
