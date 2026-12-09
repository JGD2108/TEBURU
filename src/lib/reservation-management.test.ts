import { describe, expect, it, vi } from 'vitest';
import { managePublicReservation } from './reservation-management';

describe('customer reservation management', () => {
  it('rejects an invalid management credential before changing anything', async () => {
    const client = { query: vi.fn().mockResolvedValue({ rows: [], rowCount: 0 }) };
    await expect(managePublicReservation(client as never, { token: 'a'.repeat(64), action: 'cancel' })).rejects.toMatchObject({ code: 'RESERVATION_NOT_FOUND' });
    expect(client.query).toHaveBeenCalledTimes(1);
  });
});

