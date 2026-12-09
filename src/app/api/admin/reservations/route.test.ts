import { beforeEach, describe, expect, it, vi } from 'vitest';

const { requireRole, getPoolClient, query } = vi.hoisted(() => ({ requireRole: vi.fn(), getPoolClient: vi.fn(), query: vi.fn() }));
vi.mock('@/lib/auth', () => ({ requireRole, isAuthorizationFailure: (value: unknown) => value instanceof Response }));
vi.mock('@/lib/db', () => ({ getPoolClient, query }));
vi.mock('@/lib/table-operations', () => ({
  correctReservationArrival: vi.fn().mockResolvedValue({ status: 'arrived' }),
  changeReservationStatus: vi.fn().mockResolvedValue({ status: 'confirmed' }),
  createOrUpdateReservation: vi.fn().mockResolvedValue({ id: 'res-1', access_code: 'ABC123' }),
}));

import { GET, POST, PATCH } from './route';

describe('admin reservation API', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireRole.mockResolvedValue({ userId: 'admin', role: 'admin', restaurantId: 'r1', isPlatformAdmin: false });
    query.mockResolvedValue({ rows: [], rowCount: 0 });
  });

  it('scopes reservation reads to the authenticated restaurant', async () => {
    const response = await GET(new Request('http://localhost/api/admin/reservations'));
    expect(response.status).toBe(200);
    expect(query).toHaveBeenCalledWith(expect.stringContaining('WHERE r.restaurant_id = $1'), expect.arrayContaining(['r1']));
  });

  it('creates reservations transactionally and returns the exclusive code', async () => {
    const client = { query: vi.fn().mockResolvedValue({}), release: vi.fn() };
    getPoolClient.mockResolvedValue(client);
    const response = await POST(new Request('http://localhost/api/admin/reservations', { method: 'POST', body: JSON.stringify({ customer_name: 'Ana', party_size: 2, starts_at: '2030-01-01T18:00:00Z', ends_at: '2030-01-01T19:00:00Z', table_ids: ['t1'] }) }));
    expect(response.status).toBe(200);
    expect(client.query).toHaveBeenNthCalledWith(1, 'BEGIN');
    expect(client.query).toHaveBeenCalledWith('COMMIT');
    expect(await response.json()).toMatchObject({ data: { access_code: 'ABC123' } });
  });
});

it('interprets staff datetime-local fields using the restaurant timezone', async () => {
  const { createOrUpdateReservation } = await import('@/lib/table-operations');
  const client = { query: vi.fn(async (sql: string) => sql.includes('AT TIME ZONE') ? { rows: [{ instant: new Date('2030-01-02T00:00:00Z'), valid: true }] } : {}), release: vi.fn() };
  getPoolClient.mockResolvedValue(client);
  const response = await POST(new Request('http://localhost/api/admin/reservations', { method: 'POST', body: JSON.stringify({ customer_name: 'Ana', customer_contact: '123', party_size: 2, starts_at: '2030-01-01T19:00', ends_at: '2030-01-01T20:00', table_ids: ['t1'] }) }));
  expect(response.status).toBe(200);
  expect(createOrUpdateReservation).toHaveBeenCalledWith(client, expect.anything(), expect.objectContaining({ starts_at: '2030-01-02T00:00:00.000Z' }), undefined);
});


it('allows staff to confirm a pending reservation', async () => {
  const client = { query: vi.fn().mockResolvedValue({}), release: vi.fn() };
  getPoolClient.mockResolvedValue(client);
  const response = await PATCH(new Request('http://localhost/api/admin/reservations', { method: 'PATCH', body: JSON.stringify({ id: 'reservation', action: 'confirm' }) }));
  expect(response.status).toBe(200);
  expect(client.query).toHaveBeenCalledWith('COMMIT');
});

it('records a missed arrival through the staff reservation action', async () => {
  const { correctReservationArrival } = await import('@/lib/table-operations');
  const client = { query: vi.fn().mockResolvedValue({}), release: vi.fn() };
  getPoolClient.mockResolvedValue(client);
  const correction = { id: 'reservation', action: 'correct_arrival', actual_arrival_at: '2020-01-01T13:30' };
  const response = await PATCH(new Request('http://localhost/api/admin/reservations', { method: 'PATCH', body: JSON.stringify(correction) }));
  expect(response.status).toBe(200);
  expect(correctReservationArrival).toHaveBeenCalledWith(client, expect.objectContaining({ restaurantId: 'r1' }), correction.id, correction.actual_arrival_at);
  expect(client.query).toHaveBeenCalledWith('COMMIT');
  expect(await response.json()).toMatchObject({ data: { status: 'arrived' } });
});
