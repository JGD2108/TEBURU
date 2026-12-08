import { afterEach, describe, expect, it, vi } from 'vitest';

const { query, requireRole } = vi.hoisted(() => ({ query: vi.fn(), requireRole: vi.fn() }));
vi.mock('@/lib/db', () => ({ query }));
vi.mock('@/lib/auth', () => ({ requireRole, isAuthorizationFailure: (value: unknown) => value instanceof Response }));

import { GET } from './route';

const alert = {
  session_id: 'session-1', order_id: 'order-1', order_item_id: 'item-1', item_name: 'Arepas',
  table_number: 1, ready_at: null, waiter_id: 'waiter-1', assignment_revision: '1',
  version: 2, servable_quantity: 2, pending_quantity: 2, service_course_name: 'General',
};

describe('GET /api/salon', () => {
  afterEach(() => vi.resetAllMocks());

  it('returns the current waiter’s servable balance', async () => {
    requireRole.mockResolvedValue({ userId: 'waiter-1', name: 'Waiter', role: 'waiter', restaurantId: 'restaurant-1' });
    query.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [alert, { ...alert, waiter_id: 'waiter-2' }] });
    const response = await GET(new Request('http://localhost/api/salon'));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ready_item_alerts: [alert] });
  });

  it('keeps eligible unassigned lines visible to an administrator', async () => {
    requireRole.mockResolvedValue({ userId: 'admin-1', name: 'Admin', role: 'admin', restaurantId: 'restaurant-1' });
    const unassignedAlert = { ...alert, waiter_id: null };
    query.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [unassignedAlert] });
    const response = await GET(new Request('http://localhost/api/salon'));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ready_item_alerts: [unassignedAlert] });
  });
});
