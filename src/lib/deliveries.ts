import type { PoolClient } from 'pg';
import type { StaffSession } from '@/lib/auth';
import type { DeliveryMode, ServiceEligibilityLine } from '@/lib/service-eligibility';
import type { OrderServiceWaits } from '@/lib/service-waits';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isServiceId(value: unknown): value is string {
  return typeof value === 'string' && uuid.test(value);
}

export function isServiceVersion(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 2147483647;
}

export function isServiceQuantity(value: unknown): value is number {
  return isServiceVersion(value) && value > 0;
}

export function isServiceRevision(value: unknown): value is string {
  return typeof value === 'string' && /^(0|[1-9][0-9]{0,18})$/.test(value);
}

export class ServiceError extends Error {
  constructor(public readonly status: 400 | 403 | 409, message: string) {
    super(message);
  }
}

type LockedDeliveryTable = { id: string; table_number: number; assigned_waiter_id: string | null; current_session_id: string };
export type LockedDeliverySession = {
  id: string;
  status: string;
  waiter_id: string | null;
  pending_revision: string;
  assignment_revision: string;
  tables: LockedDeliveryTable[];
};

/** Share the lock order with group assignment and checkout. */
export async function lockDeliverySessions(client: PoolClient, restaurantId: string, sessionIds: string[]) {
  const { rows: tables } = await client.query<LockedDeliveryTable>(
    `SELECT id, table_number, assigned_waiter_id, current_session_id
     FROM tables WHERE restaurant_id = $1 AND current_session_id = ANY($2::uuid[])
     ORDER BY id FOR UPDATE`, [restaurantId, sessionIds],
  );
  const { rows: sessions } = await client.query<Omit<LockedDeliverySession, 'tables'>>(
    `SELECT id, status, waiter_id, pending_revision, assignment_revision
     FROM sessions WHERE restaurant_id = $1 AND id = ANY($2::uuid[])
     ORDER BY id FOR UPDATE`, [restaurantId, sessionIds],
  );
  return new Map(sessions.map((session) => [session.id, {
    ...session, tables: tables.filter((table) => table.current_session_id === session.id),
  }]));
}

export async function assertServiceActor(client: PoolClient, staff: StaffSession) {
  const restaurant = await client.query(
    "SELECT 1 FROM restaurants WHERE id = $1 AND status = 'active' FOR SHARE",
    [staff.restaurantId],
  );
  if (restaurant.rows.length) {
    const member = await client.query(
      'SELECT 1 FROM staff WHERE user_id = $1 AND restaurant_id = $2 AND role = $3 FOR SHARE',
      [staff.userId, staff.restaurantId, staff.role],
    );
    if (member.rows.length) return;
    if (staff.isPlatformAdmin && staff.role === 'admin') {
      const platform = await client.query('SELECT 1 FROM platform_admins WHERE user_id = $1 FOR SHARE', [staff.userId]);
      if (platform.rows.length) return;
    }
  }
  throw new ServiceError(403, 'No tienes permiso para esta operación');
}

export function assertSessionCanChange(session: LockedDeliverySession) {
  if (session.status !== 'active' || !session.tables.length) {
    throw new ServiceError(409, 'La sesión ya no está activa');
  }
}

export async function lockGuestServiceSession(
  client: PoolClient, guest: { restaurantId: string; sessionId: string },
) {
  const sessions = await lockDeliverySessions(client, guest.restaurantId, [guest.sessionId]);
  const session = sessions.get(guest.sessionId);
  if (!session) throw new ServiceError(409, 'La sesión ya no está activa');
  assertSessionCanChange(session);
}

export function staffMayAccessLockedSession(staff: StaffSession, session: LockedDeliverySession) {
  return staff.role === 'admin' || (
    staff.role === 'waiter' && session.waiter_id === staff.userId &&
    session.tables.every((table) => table.assigned_waiter_id === staff.userId)
  );
}

export function assertDeliveryPermission(staff: StaffSession, session: LockedDeliverySession) {
  if (!staffMayAccessLockedSession(staff, session)) {
    throw new ServiceError(403, 'No puedes entregar pedidos de otra mesa');
  }
}

export function assertAssignmentRevision(session: LockedDeliverySession, revision: string | undefined) {
  if (session.assignment_revision !== revision) {
    throw new ServiceError(409, 'Cambió la asignación de la mesa. Actualiza el salón');
  }
}

export type ServiceReceiptKey = {
  sessionId: string;
  targetId: string;
  operationId: string;
  action: string;
  request: unknown;
};

function serviceReceiptValues(staff: StaffSession, key: ServiceReceiptKey) {
  return [staff.restaurantId, key.sessionId, staff.userId, key.targetId, key.operationId, key.action, JSON.stringify(key.request)];
}

export async function readServiceReceipt<T>(client: PoolClient, staff: StaffSession, key: ServiceReceiptKey) {
  const result = await client.query<{ matches: boolean; response: T }>(
    `SELECT action = $6 AND request = $7::jsonb AS matches, response
     FROM service_operation_receipts
     WHERE restaurant_id = $1 AND session_id = $2 AND actor_user_id = $3 AND target_id = $4 AND operation_id = $5`,
    serviceReceiptValues(staff, key),
  );
  const receipt = result.rows[0];
  if (!receipt) return null;
  if (!receipt.matches) throw new ServiceError(409, 'El intento ya corresponde a otra acción');
  return receipt.response;
}

export async function writeServiceReceipt(client: PoolClient, staff: StaffSession, key: ServiceReceiptKey, response: unknown) {
  await client.query(
    `INSERT INTO service_operation_receipts
       (restaurant_id, session_id, actor_user_id, target_id, operation_id, action, request, response)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb)`,
    [...serviceReceiptValues(staff, key), JSON.stringify(response)],
  );
}

export type ServiceItem = {
  id: string;
  order_id: string;
  quantity: number;
  ready_quantity: number;
  served_quantity: number;
  cancelled_quantity: number;
  preparing_quantity: number;
  servable_quantity: number;
  pending_quantity: number;
  kitchen_status: string;
  priority: string;
  version: number;
};

export const serviceItemColumns = `oi.id, oi.order_id, oi.quantity, oi.ready_quantity,
  oi.served_quantity, oi.cancelled_quantity, oi.preparing_quantity, oi.servable_quantity,
  oi.pending_quantity, oi.kitchen_status, oi.priority, oi.version`;

export type ServiceOrderLine = ServiceItem & ServiceEligibilityLine;

export async function lockServiceOrder(client: PoolClient, restaurantId: string, sessionId: string, orderId: string) {
  const { rows: [order] } = await client.query<{
    status: string; delivery_mode: DeliveryMode; delivery_mode_locked: boolean;
    service_revision: string; waits: OrderServiceWaits | null;
  }>(
    `SELECT o.status, o.delivery_mode, o.delivery_mode_locked, o.service_revision, w.state AS waits
     FROM orders o LEFT JOIN order_service_waits w ON w.order_id = o.id
     WHERE o.restaurant_id = $1 AND o.session_id = $2 AND o.id = $3 FOR UPDATE OF o`,
    [restaurantId, sessionId, orderId],
  );
  if (!order) throw new ServiceError(409, 'El pedido no está disponible en esta sesión');
  const { rows: lines } = await client.query<ServiceOrderLine>(
    `SELECT ${serviceItemColumns}, oi.id AS order_item_id,
       COALESCE(oi.service_course_id, oi.restaurant_id) AS service_course_id, oi.service_course_name, oi.service_course_order
     FROM order_items oi WHERE oi.restaurant_id = $1 AND oi.order_id = $2 ORDER BY oi.id FOR UPDATE`,
    [restaurantId, orderId],
  );
  return { order, lines };
}

export async function recordServiceEvent(client: PoolClient, staff: StaffSession, args: {
  item: { id: string | null; order_id: string };
  occurredAt?: Date;
  eventType: string;
  fromStatus?: string;
  toStatus?: string;
  metadata: Record<string, unknown>;
}) {
  const { rows } = await client.query<{ id: string; created_at: Date }>(
    `INSERT INTO order_events
       (order_id, order_item_id, actor_staff_id, event_type, from_status, to_status, metadata, created_at)
     VALUES ($1, $2, (SELECT user_id FROM staff WHERE user_id = $3 AND restaurant_id = $4), $5, $6, $7, $8::jsonb, COALESCE($9, statement_timestamp()))
     RETURNING id, created_at`,
    [args.item.order_id, args.item.id, staff.userId, staff.restaurantId, args.eventType,
      args.fromStatus ?? null, args.toStatus ?? null,
      JSON.stringify({ ...args.metadata, authenticated_actor_user_id: staff.userId }), args.occurredAt ?? null],
  );
  return { id: rows[0].id, created_at: rows[0].created_at.toISOString() };
}

export type PendingServiceItem = { order_item_id: string; item_name: string; pending_quantity: number };

export async function getPendingServiceItems(client: PoolClient, restaurantId: string, sessionId: string) {
  const result = await client.query<PendingServiceItem>(
    `SELECT oi.id AS order_item_id, COALESCE(NULLIF(oi.item_name, ''), mi.name) AS item_name, oi.pending_quantity
     FROM order_items oi
     JOIN orders o ON o.id = oi.order_id AND o.restaurant_id = oi.restaurant_id
     LEFT JOIN menu_items mi ON mi.id = oi.menu_item_id AND mi.restaurant_id = oi.restaurant_id
     WHERE o.session_id = $1 AND oi.restaurant_id = $2 AND oi.pending_quantity > 0
     ORDER BY oi.id`, [sessionId, restaurantId],
  );
  return result.rows;
}
