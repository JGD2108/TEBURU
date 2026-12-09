import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SalonDeliveryTable } from '@/lib/ready-item-alerts';

const { query, requireRole } = vi.hoisted(() => ({ query: vi.fn(), requireRole: vi.fn() }));
vi.mock('@/lib/db', () => ({ query }));
vi.mock('@/lib/auth', () => ({ requireRole, isAuthorizationFailure: (value: unknown) => value instanceof Response }));

import { GET } from './route';

const table: SalonDeliveryTable = {
  current_session_id: 'session-1', assignment_revision: '1', table_number: 1,
  session_waiter_id: 'waiter-1', can_manage_delivery: true,
  active_orders: [{ order_id: 'order-1', delivery_mode: 'as_ready', service_revision: '4', items: [{
    order_item_id: 'item-1', item_name: 'Arepas', ready_at: null,
    version: 2, servable_quantity: 2, pending_quantity: 2,
    service_course_id: 'general', service_course_name: 'General', service_course_order: 0,
  }] }],
};

describe('GET /api/salon', () => {
  afterEach(() => vi.resetAllMocks());

  it('shows the current waiter’s servable balance once per group', async () => {
    requireRole.mockResolvedValue({ userId: 'waiter-1', name: 'Waiter', role: 'waiter', restaurantId: 'restaurant-1' });
    query.mockResolvedValue({ rows: [
      table,
      { ...table, table_number: 2 },
      { ...table, table_number: 3, current_session_id: 'session-2', session_waiter_id: 'waiter-2', can_manage_delivery: false, active_orders: [] },
    ] });
    const response = await GET(new Request('http://localhost/api/salon'));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      ready_item_alerts: [{
        session_id: 'session-1', order_id: 'order-1', order_item_id: 'item-1', item_name: 'Arepas',
        table_number: 1, waiter_id: 'waiter-1', assignment_revision: '1', service_revision: '4',
        version: 2, servable_quantity: 2, pending_quantity: 2, service_course_name: 'General',
      }],
    });
  });

  it('keeps eligible unassigned lines visible to an administrator', async () => {
    requireRole.mockResolvedValue({ userId: 'admin-1', name: 'Admin', role: 'admin', restaurantId: 'restaurant-1' });
    query.mockResolvedValue({ rows: [{ ...table, session_waiter_id: null }] });
    const response = await GET(new Request('http://localhost/api/salon'));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ready_item_alerts: [{ order_item_id: 'item-1', waiter_id: null }] });
  });
});
