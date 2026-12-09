import { describe, expect, it, vi } from 'vitest';
import { managePublicReservation } from './reservation-management';

describe('customer reservation management', () => {
  it('rejects an invalid management credential before changing anything', async () => {
    const client = { query: vi.fn().mockResolvedValue({ rows: [], rowCount: 0 }) };
    await expect(managePublicReservation(client as never, { token: 'a'.repeat(64), action: 'cancel' })).rejects.toMatchObject({ code: 'RESERVATION_NOT_FOUND' });
    expect(client.query).toHaveBeenCalledTimes(1);
  });
  it('does not allow the customer to cancel after arrival', async () => {
    const query = vi.fn()
      .mockResolvedValueOnce({ rowCount: 1, rows: [{ id: 'reservation', restaurant_id: 'restaurant' }] })
      .mockResolvedValueOnce({ rowCount: 1, rows: [{}] })
      .mockResolvedValueOnce({ rowCount: 1, rows: [] })
      .mockResolvedValueOnce({ rowCount: 1, rows: [{ status: 'arrived', table_ids: [] }] });
    await expect(managePublicReservation({ query } as never, { token: 'a'.repeat(64), action: 'cancel' })).rejects.toMatchObject({ code: 'RESERVATION_STATE_INVALID' });
    expect(query.mock.calls.some(([sql]) => sql.startsWith('UPDATE'))).toBe(false);
  });

});
