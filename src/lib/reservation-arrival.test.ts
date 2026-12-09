import { describe, expect, it, vi } from 'vitest';
import { recordReservationArrivalByCode, seatReservation } from '@/lib/table-operations';

describe('reservation arrival', () => {
  it('records arrival without opening a session', async () => {
    const query = vi.fn().mockResolvedValueOnce({ rowCount: 1, rows: [{ id: 'reservation', status: 'pending' }] }).mockResolvedValueOnce({ rowCount: 1, rows: [{ table_ids: ['table'] }] }).mockResolvedValue({ rowCount: 1, rows: [] });
    const result = await recordReservationArrivalByCode({ query } as never, 'table', '123456', 'restaurant');
    expect(result).toMatchObject({ reservation_id: 'reservation', arrived: true });
    expect(query.mock.calls.some(([sql]) => String(sql).includes('INSERT INTO sessions'))).toBe(false);
  });
});

const admin = { userId: 'staff', restaurantId: 'restaurant', role: 'admin' } as never;
const reservationId = '44444444-4444-4444-8444-444444444444';

describe('staff seats a reservation', () => {
  it('rejects an insufficient set of tables before creating a session', async () => {
    const query = vi.fn().mockResolvedValueOnce({ rowCount: 1, rows: [{ id: 'table', capacity: 4, status: 'available', current_session_id: null }] }).mockResolvedValueOnce({ rowCount: 1, rows: [{ id: reservationId, status: 'arrived', party_size: 5, table_ids: ['table'] }] }).mockResolvedValueOnce({ rowCount: 0, rows: [] });
    await expect(seatReservation({ query } as never, admin, reservationId)).rejects.toMatchObject({ code: 'TABLE_UNAVAILABLE' });
    expect(query.mock.calls.some(([sql]) => String(sql).includes('INSERT INTO sessions'))).toBe(false);
  });
  it('rejects a second opening for the same reservation', async () => {
    const query = vi.fn().mockResolvedValueOnce({ rowCount: 1, rows: [{ id: 'table' }] }).mockResolvedValueOnce({ rowCount: 1, rows: [{ id: reservationId, status: 'arrived', party_size: 2, table_ids: ['table'] }] }).mockResolvedValueOnce({ rowCount: 1, rows: [{}] });
    await expect(seatReservation({ query } as never, admin, reservationId)).rejects.toMatchObject({ code: 'RESERVATION_STATE_INVALID' });
  });
});
