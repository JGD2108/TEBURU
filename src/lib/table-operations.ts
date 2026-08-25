import { randomInt } from 'node:crypto';
import type { PoolClient } from 'pg';
import type { StaffSession } from '@/lib/auth';
import { TableOperationError, type ReservationInput } from '@/lib/table-operations-types';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type LockedTable = { id: string; table_number: number; status: string; current_session_id: string | null; assigned_waiter_id: string | null };
type ActiveSession = { id: string; waiter_id: string | null; code: string };

export function parseUuid(value: unknown, field = 'table_id') {
  if (typeof value !== 'string' || !uuid.test(value)) throw new TableOperationError('INVALID_INPUT', `${field} inválido`);
  return value;
}

export function parseUuidList(value: unknown, field = 'table_ids') {
  if (!Array.isArray(value) || value.length < 1 || value.length > 20) throw new TableOperationError('INVALID_INPUT', `${field} inválido`);
  const ids = [...new Set(value.map((item) => parseUuid(item, field)))];
  return ids;
}

async function lockGroup(client: PoolClient, restaurantId: string, tableId: string): Promise<LockedTable[]> {
  // Lock tables first, ordered by primary key, then their session. All table
  // mutations follow this ordering to avoid group-assignment/checkout deadlocks.
  const result = await client.query<LockedTable>(`
    WITH target AS (
      SELECT current_session_id FROM tables WHERE id = $1 AND restaurant_id = $2
    )
    SELECT t.id, t.table_number, t.status, t.current_session_id, t.assigned_waiter_id
    FROM tables t
    WHERE t.restaurant_id = $2 AND (t.id = $1 OR (
      (SELECT current_session_id FROM target) IS NOT NULL
      AND t.current_session_id = (SELECT current_session_id FROM target)
    ))
    ORDER BY t.id FOR UPDATE`, [tableId, restaurantId]);
  if (!result.rowCount) throw new TableOperationError('TABLE_NOT_FOUND');
  return result.rows;
}

async function lockSession(client: PoolClient, restaurantId: string, sessionId: string | null): Promise<ActiveSession | null> {
  if (!sessionId) return null;
  const result = await client.query<ActiveSession>(
    `SELECT id, waiter_id, code FROM sessions WHERE id = $1 AND restaurant_id = $2 AND status = 'active' FOR UPDATE`,
    [sessionId, restaurantId],
  );
  return result.rows[0] ?? null;
}

function tableIds(tables: LockedTable[]) { return tables.map((table) => table.id); }
function staffMayOperate(staff: StaffSession, tables: LockedTable[], session: ActiveSession | null) {
  return staff.role === 'admin' || (tables.every((table) => table.assigned_waiter_id === staff.userId) && (!session || session.waiter_id === staff.userId));
}

async function assertNoReservation(client: PoolClient, restaurantId: string, ids: string[]) {
  const result = await client.query(
    `SELECT 1 FROM table_reservations r JOIN reservation_tables rt ON rt.reservation_id = r.id
     WHERE r.restaurant_id = $1 AND rt.table_id = ANY($2::uuid[])
       AND r.status IN ('pending', 'confirmed') AND now() >= r.starts_at AND now() < r.ends_at LIMIT 1`,
    [restaurantId, ids],
  );
  if (result.rowCount) throw new TableOperationError('RESERVATION_ACTIVE');
}

export async function recordTableOperation(client: PoolClient, args: {
  restaurantId: string; actorId: string | null; operation: string; tableIds: string[]; sessionId?: string | null;
  reservationId?: string | null; reason?: string | null; previous?: unknown; next?: unknown; metadata?: unknown; result?: 'success' | 'rejected';
}) {
  await client.query(
    `INSERT INTO table_operation_events (restaurant_id, actor_staff_id, operation, result, table_ids, session_id, reservation_id, reason, previous_state, next_state, metadata)
     VALUES ($1, $2, $3, $4, $5::uuid[], $6, $7, $8, $9::jsonb, $10::jsonb, $11::jsonb)`,
    [args.restaurantId, args.actorId, args.operation, args.result ?? 'success', args.tableIds, args.sessionId ?? null, args.reservationId ?? null,
      args.reason ?? null, JSON.stringify(args.previous ?? {}), JSON.stringify(args.next ?? {}), JSON.stringify(args.metadata ?? {})],
  );
}

async function notifyAssignmentChange(client: PoolClient, staff: StaffSession, ids: string[], sessionId: string | null, previousWaiterId: string | null, nextWaiterId: string | null) {
  const recipients = [...new Set([previousWaiterId, nextWaiterId].filter((id): id is string => Boolean(id) && id !== staff.userId))];
  if (!recipients.length) return;
  const kind = previousWaiterId && nextWaiterId ? 'reassigned' : nextWaiterId ? 'assigned' : 'unassigned';
  await client.query(
    `INSERT INTO table_assignment_notifications (restaurant_id, recipient_staff_id, actor_staff_id, table_ids, session_id, kind)
     SELECT $1, unnest($2::uuid[]), $3, $4::uuid[], $5, $6`,
    [staff.restaurantId, recipients, staff.userId, ids, sessionId, kind],
  );
}

export async function assignGroup(client: PoolClient, staff: StaffSession, tableId: string, waiterId: string | null) {
  const tables = await lockGroup(client, staff.restaurantId, tableId);
  const session = await lockSession(client, staff.restaurantId, tables[0].current_session_id);
  if (staff.role === 'waiter') {
    if (waiterId !== null && waiterId !== staff.userId || tables.some((table) => table.assigned_waiter_id && table.assigned_waiter_id !== staff.userId)) throw new TableOperationError('FORBIDDEN');
  } else if (waiterId) {
    const waiter = await client.query(`SELECT 1 FROM staff WHERE user_id = $1 AND restaurant_id = $2 AND role = 'waiter'`, [waiterId, staff.restaurantId]);
    if (!waiter.rowCount) throw new TableOperationError('INVALID_WAITER');
  }
  const current = [...new Set(tables.map((table) => table.assigned_waiter_id).filter(Boolean))];
  if (current.length > 1) throw new TableOperationError('GROUP_CONFLICT');
  const previousWaiterId = current[0] ?? null;
  if (staff.role === 'waiter' && waiterId === null && previousWaiterId !== staff.userId) throw new TableOperationError('FORBIDDEN');
  const ids = tableIds(tables);
  await client.query(`UPDATE tables SET assigned_waiter_id = $1 WHERE restaurant_id = $2 AND id = ANY($3::uuid[])`, [waiterId, staff.restaurantId, ids]);
  if (session) await client.query(`UPDATE sessions SET waiter_id = $1 WHERE id = $2 AND restaurant_id = $3`, [waiterId, session.id, staff.restaurantId]);
  await notifyAssignmentChange(client, staff, ids, session?.id ?? null, previousWaiterId, waiterId);
  const operation = waiterId ? (previousWaiterId && previousWaiterId !== waiterId ? 'reassign' : 'assign') : 'unassign';
  await recordTableOperation(client, { restaurantId: staff.restaurantId, actorId: staff.userId, operation, tableIds: ids, sessionId: session?.id, previous: { waiter_id: previousWaiterId }, next: { waiter_id: waiterId } });
  return { table_ids: ids, table_numbers: tables.map((table) => table.table_number).sort((a, b) => a - b), session_id: session?.id ?? null, waiter_id: waiterId, idempotent: previousWaiterId === waiterId };
}

function code() { return randomInt(0, 1_000_000).toString().padStart(6, '0'); }

export async function openTables(client: PoolClient, staff: StaffSession | null, requestedIds: string[], source: 'staff' | 'qr', publicRestaurantId?: string) {
  const ids = [...new Set(requestedIds)].sort();
  const restaurantId = staff?.restaurantId ?? publicRestaurantId;
  if (!restaurantId) throw new TableOperationError('TABLE_NOT_FOUND');
  const locked = await client.query<LockedTable>(`SELECT id, table_number, status, current_session_id, assigned_waiter_id FROM tables WHERE restaurant_id = $1 AND id = ANY($2::uuid[]) ORDER BY id FOR UPDATE`, [restaurantId, ids]);
  if (locked.rowCount !== ids.length) throw new TableOperationError('TABLE_NOT_FOUND');
  const tables = locked.rows;
  if (!staff && tables.some((table) => table.id !== ids[0])) throw new TableOperationError('GROUP_CONFLICT');
  await assertNoReservation(client, restaurantId, ids);
  const existing = tables.find((table) => table.current_session_id)?.current_session_id;
  if (existing) {
    if (tables.some((table) => table.current_session_id !== existing)) throw new TableOperationError('GROUP_CONFLICT');
    const session = await lockSession(client, restaurantId, existing);
    if (!session) throw new TableOperationError('TABLE_UNAVAILABLE');
    if (staff && !staffMayOperate(staff, tables, session)) throw new TableOperationError('FORBIDDEN');
    return { session_id: session.id, code: session.code, tables, reused: true };
  }
  if (tables.some((table) => table.status !== 'available')) throw new TableOperationError('TABLE_UNAVAILABLE');
  if (staff && staff.role === 'waiter' && tables.some((table) => table.assigned_waiter_id !== staff.userId)) throw new TableOperationError('FORBIDDEN');
  const waiterIds = new Set(tables.map((table) => table.assigned_waiter_id));
  if (waiterIds.size > 1) throw new TableOperationError('GROUP_CONFLICT');
  const accessCode = code();
  const created = await client.query<{ id: string }>(`INSERT INTO sessions (restaurant_id, table_id, status, code, waiter_id) VALUES ($1, $2, 'active', $3, $4) RETURNING id`, [restaurantId, tables[0].id, accessCode, tables[0].assigned_waiter_id]);
  await client.query(`INSERT INTO session_tables (session_id, table_id, is_primary) SELECT $1, id, id = $2 FROM unnest($3::uuid[]) id`, [created.rows[0].id, tables[0].id, ids]);
  await client.query(`UPDATE tables SET status = 'occupied', current_session_id = $1, access_code = $2, needs_attention = false WHERE restaurant_id = $3 AND id = ANY($4::uuid[])`, [created.rows[0].id, accessCode, restaurantId, ids]);
  await recordTableOperation(client, { restaurantId, actorId: staff?.userId ?? null, operation: source === 'qr' ? 'qr_open' : 'open', tableIds: ids, sessionId: created.rows[0].id, next: { status: 'occupied', waiter_id: tables[0].assigned_waiter_id } });
  return { session_id: created.rows[0].id, code: accessCode, tables, reused: false };
}

export async function regenerateCode(client: PoolClient, staff: StaffSession, tableId: string) {
  if (staff.role !== 'admin') throw new TableOperationError('FORBIDDEN');
  const tables = await lockGroup(client, staff.restaurantId, tableId);
  const session = await lockSession(client, staff.restaurantId, tables[0].current_session_id);
  if (!session) throw new TableOperationError('SESSION_NOT_FOUND');
  const accessCode = code();
  await client.query(`UPDATE sessions SET code = $1 WHERE id = $2 AND restaurant_id = $3`, [accessCode, session.id, staff.restaurantId]);
  await client.query(`UPDATE tables SET access_code = $1 WHERE restaurant_id = $2 AND current_session_id = $3`, [accessCode, staff.restaurantId, session.id]);
  await recordTableOperation(client, { restaurantId: staff.restaurantId, actorId: staff.userId, operation: 'code_regenerated', tableIds: tableIds(tables), sessionId: session.id });
  return { session_id: session.id, code: accessCode, table_ids: tableIds(tables) };
}

export async function closeGroup(client: PoolClient, staff: StaffSession, tableId: string, force: boolean, reason?: string, approvedItemIds?: string[]) {
  const tables = await lockGroup(client, staff.restaurantId, tableId);
  const session = await lockSession(client, staff.restaurantId, tables[0].current_session_id);
  if (!session) throw new TableOperationError('SESSION_NOT_FOUND');
  if (!staffMayOperate(staff, tables, session)) throw new TableOperationError('FORBIDDEN');
  const pending = await client.query<{ id: string }>(`SELECT oi.id FROM order_items oi JOIN orders o ON o.id = oi.order_id AND o.restaurant_id = oi.restaurant_id WHERE o.session_id = $1 AND oi.restaurant_id = $2 AND oi.delivered_at IS NULL AND o.status NOT IN ('delivered', 'cancelled') ORDER BY oi.id FOR UPDATE`, [session.id, staff.restaurantId]);
  if (pending.rowCount && !force) throw new TableOperationError('PENDING_ITEMS');
  if (force) {
    if (staff.role !== 'admin') throw new TableOperationError('FORBIDDEN');
    if (!reason?.trim() || !Array.isArray(approvedItemIds) || approvedItemIds.length !== pending.rowCount || pending.rows.some((item) => !approvedItemIds.includes(item.id))) throw new TableOperationError('FORCE_CLOSE_APPROVAL_REQUIRED');
    if (pending.rowCount) await client.query(`UPDATE order_items SET delivered_at = now() WHERE id = ANY($1::uuid[]) AND restaurant_id = $2`, [pending.rows.map((item) => item.id), staff.restaurantId]);
    await client.query(`UPDATE orders SET status = 'delivered' WHERE session_id = $1 AND restaurant_id = $2 AND status NOT IN ('delivered', 'cancelled')`, [session.id, staff.restaurantId]);
  }
  await client.query(`UPDATE sessions SET status = 'closed', ended_at = now() WHERE id = $1 AND restaurant_id = $2`, [session.id, staff.restaurantId]);
  await client.query(`UPDATE guest_access_tokens SET revoked_at = now() WHERE session_id = $1 AND revoked_at IS NULL`, [session.id]);
  await client.query(`UPDATE tables SET status = 'available', current_session_id = NULL, access_code = NULL, needs_attention = false WHERE restaurant_id = $1 AND current_session_id = $2`, [staff.restaurantId, session.id]);
  await recordTableOperation(client, { restaurantId: staff.restaurantId, actorId: staff.userId, operation: force ? 'force_close' : 'close', tableIds: tableIds(tables), sessionId: session.id, reason: reason?.trim(), metadata: { approved_order_item_ids: pending.rows.map((item) => item.id) } });
  return { session_id: session.id, table_ids: tableIds(tables), force_closed: force };
}

export async function createOrUpdateReservation(client: PoolClient, staff: StaffSession, input: ReservationInput, reservationId?: string) {
  if (staff.role !== 'admin') throw new TableOperationError('FORBIDDEN');
  const ids = parseUuidList(input.table_ids);
  const startsAt = new Date(input.starts_at); const endsAt = new Date(input.ends_at);
  if (!input.customer_name?.trim() || !Number.isInteger(input.party_size) || input.party_size < 1 || Number.isNaN(startsAt.valueOf()) || Number.isNaN(endsAt.valueOf()) || endsAt <= startsAt) throw new TableOperationError('INVALID_INPUT');
  const tables = await client.query<{ id: string }>('SELECT id FROM tables WHERE restaurant_id = $1 AND id = ANY($2::uuid[]) ORDER BY id FOR UPDATE', [staff.restaurantId, ids]);
  if (tables.rowCount !== ids.length) throw new TableOperationError('TABLE_NOT_FOUND');
  const overlap = await client.query(`SELECT 1 FROM table_reservations r JOIN reservation_tables rt ON rt.reservation_id = r.id WHERE r.restaurant_id = $1 AND rt.table_id = ANY($2::uuid[]) AND r.status IN ('pending', 'confirmed') AND r.starts_at < $3 AND r.ends_at > $4 ${reservationId ? 'AND r.id <> $5' : ''} LIMIT 1`, reservationId ? [staff.restaurantId, ids, endsAt, startsAt, reservationId] : [staff.restaurantId, ids, endsAt, startsAt]);
  if (overlap.rowCount) throw new TableOperationError('RESERVATION_CONFLICT');
  let id = reservationId;
  if (id) {
    const updated = await client.query<{ id: string }>(`UPDATE table_reservations SET customer_name = $1, customer_contact = $2, party_size = $3, starts_at = $4, ends_at = $5, status = $6, notes = $7, updated_at = now() WHERE id = $8 AND restaurant_id = $9 AND status <> 'cancelled' RETURNING id`, [input.customer_name.trim(), input.customer_contact?.trim() || null, input.party_size, startsAt, endsAt, input.status ?? 'confirmed', input.notes?.trim() || null, id, staff.restaurantId]);
    if (!updated.rowCount) throw new TableOperationError('RESERVATION_NOT_FOUND');
    await client.query('DELETE FROM reservation_tables WHERE reservation_id = $1', [id]);
  } else {
    const created = await client.query<{ id: string }>(`INSERT INTO table_reservations (restaurant_id, customer_name, customer_contact, party_size, starts_at, ends_at, status, notes, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`, [staff.restaurantId, input.customer_name.trim(), input.customer_contact?.trim() || null, input.party_size, startsAt, endsAt, input.status ?? 'confirmed', input.notes?.trim() || null, staff.userId]);
    id = created.rows[0].id;
  }
  await client.query('INSERT INTO reservation_tables (reservation_id, table_id) SELECT $1, unnest($2::uuid[])', [id, ids]);
  await recordTableOperation(client, { restaurantId: staff.restaurantId, actorId: staff.userId, operation: reservationId ? 'reservation_updated' : 'reservation_created', tableIds: ids, reservationId: id, next: { starts_at: startsAt.toISOString(), ends_at: endsAt.toISOString(), party_size: input.party_size } });
  return { id, table_ids: ids };
}
