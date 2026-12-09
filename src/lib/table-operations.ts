import { createHash, randomInt } from 'node:crypto';
import type { PoolClient } from 'pg';
import type { StaffSession } from '@/lib/auth';
import { TableOperationError, type ReservationInput } from '@/lib/table-operations-types';
import { chooseReservationTables, reservedTableIds } from '@/lib/reservation-availability';
import { protectedReservationStart, reservationArrivalDeadline, reservationProtectsAfter } from './reservation-conflicts';
import { isDateTimeInputError } from './reservation-time';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type LockedTable = { id: string; table_number: number; status: string; current_session_id: string | null; assigned_waiter_id: string | null };
type ActiveSession = { id: string; waiter_id: string | null; code: string };
type SeatingTable = LockedTable & { capacity: number };
type SeatingReservation = { party_size: number; starts_at: string; status: string; table_ids: string[] };
type ReservationToSeat = SeatingReservation & { access_code: string | null };
type ReservationClock = 'now()' | 'statement_timestamp()';
const qrReservationClock = 'statement_timestamp()';
const openingOperation = `(operation = 'open' OR (operation = 'reservation_arrived' AND session_id IS NOT NULL))`;

export function parseUuid(value: unknown, field = 'table_id') {
  if (typeof value !== 'string' || !uuid.test(value)) throw new TableOperationError('INVALID_INPUT', `${field} invÃ¡lido`);
  return value;
}

export function parseUuidList(value: unknown, field = 'table_ids') {
  if (!Array.isArray(value) || value.length < 1 || value.length > 20) throw new TableOperationError('INVALID_INPUT', `${field} invÃ¡lido`);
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

export async function hasActiveReservation(
  client: PoolClient, restaurantId: string, ids: string[], excludeReservationId?: string, evaluatedAt: ReservationClock = 'now()',
) {
  const result = await client.query(
    `SELECT 1 FROM table_reservations r JOIN reservation_tables rt ON rt.reservation_id = r.id
     LEFT JOIN restaurant_settings settings ON settings.restaurant_id = r.restaurant_id
     WHERE r.restaurant_id = $1 AND rt.table_id = ANY($2::uuid[])
       AND r.id IS DISTINCT FROM $3::uuid
       AND ((r.status = 'arrived' AND r.waiting_since IS NOT NULL)
         OR (${evaluatedAt} >= ${protectedReservationStart('r.starts_at')} AND ${reservationProtectsAfter('r', evaluatedAt, 'settings', evaluatedAt)})) LIMIT 1`,
    [restaurantId, ids, excludeReservationId ?? null],
  );
  return Boolean(result.rowCount);
}

export async function recordTableOperation(client: PoolClient, args: {
  restaurantId: string; actorId: string | null; operation: string; tableIds: string[]; sessionId?: string | null;
  reservationId?: string | null; reason?: string | null; previous?: unknown; next?: unknown; metadata?: unknown; result?: 'success' | 'rejected';
}) {
  const baseMetadata = args.metadata && typeof args.metadata === 'object' && !Array.isArray(args.metadata)
    ? args.metadata as Record<string, unknown>
    : {};
  const metadata = args.actorId
    ? { ...baseMetadata, authenticated_actor_user_id: args.actorId }
    : baseMetadata;
  await client.query(
    `INSERT INTO table_operation_events (restaurant_id, actor_staff_id, operation, result, table_ids, session_id, reservation_id, reason, previous_state, next_state, metadata)
     VALUES ($1, (SELECT s.user_id FROM staff s WHERE s.user_id = $2 AND s.restaurant_id = $1 LIMIT 1), $3, $4, $5::uuid[], $6, $7, $8, $9::jsonb, $10::jsonb, $11::jsonb)`,
    [args.restaurantId, args.actorId, args.operation, args.result ?? 'success', args.tableIds, args.sessionId ?? null, args.reservationId ?? null,
      args.reason ?? null, JSON.stringify(args.previous ?? {}), JSON.stringify(args.next ?? {}), JSON.stringify(metadata)],
  );
}

async function notifyAssignmentChange(client: PoolClient, staff: StaffSession, ids: string[], sessionId: string | null, previousWaiterId: string | null, nextWaiterId: string | null) {
  const recipients = [...new Set([previousWaiterId, nextWaiterId].filter((id): id is string => Boolean(id) && id !== staff.userId))];
  if (!recipients.length) return;
  const kind = previousWaiterId && nextWaiterId ? 'reassigned' : nextWaiterId ? 'assigned' : 'unassigned';
  await client.query(
    `INSERT INTO table_assignment_notifications (restaurant_id, recipient_staff_id, actor_staff_id, table_ids, session_id, kind)
     SELECT $1, unnest($2::uuid[]), (SELECT s.user_id FROM staff s WHERE s.user_id = $3 AND s.restaurant_id = $1 LIMIT 1), $4::uuid[], $5, $6`,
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
export function sessionCredentialHash(value: string) { return createHash('sha256').update(value).digest('hex'); }

export async function openTables(client: PoolClient, staff: StaffSession | null, requestedIds: string[], source: 'staff' | 'qr', publicRestaurantId?: string) {
  const ids = [...new Set(requestedIds)].sort();
  const restaurantId = staff?.restaurantId ?? publicRestaurantId;
  if (!restaurantId) throw new TableOperationError('TABLE_NOT_FOUND');
  const locked = await client.query<LockedTable>(`SELECT id, table_number, status, current_session_id, assigned_waiter_id FROM tables WHERE restaurant_id = $1 AND id = ANY($2::uuid[]) ORDER BY id FOR UPDATE`, [restaurantId, ids]);
  if (locked.rowCount !== ids.length) throw new TableOperationError('TABLE_NOT_FOUND');
  const tables = locked.rows;
  if (!staff && tables.some((table) => table.id !== ids[0])) throw new TableOperationError('GROUP_CONFLICT');
  const existing = tables.find((table) => table.current_session_id)?.current_session_id;
  if (existing) {
    if (tables.some((table) => table.current_session_id !== existing)) throw new TableOperationError('GROUP_CONFLICT');
    const session = await lockSession(client, restaurantId, existing);
    if (!session) throw new TableOperationError('TABLE_UNAVAILABLE');
    if (staff && !staffMayOperate(staff, tables, session)) throw new TableOperationError('FORBIDDEN');
    return { session_id: session.id, code: session.code, session_access_code: session.code, tables, reused: true };
  }
  // A QR request can wait for these locks across the start of the protection window.
  if (await hasActiveReservation(client, restaurantId, ids, undefined, source === 'qr' ? qrReservationClock : undefined)) {
    throw new TableOperationError('RESERVATION_ACTIVE');
  }
  if (tables.some((table) => table.status !== 'available')) throw new TableOperationError('TABLE_UNAVAILABLE');
  if (staff && staff.role === 'waiter' && tables.some((table) => table.assigned_waiter_id !== staff.userId)) throw new TableOperationError('FORBIDDEN');
  const waiterIds = new Set(tables.map((table) => table.assigned_waiter_id));
  if (waiterIds.size > 1) throw new TableOperationError('GROUP_CONFLICT');
  const accessCode = code();
  const created = await client.query<{ id: string }>(`INSERT INTO sessions (restaurant_id, table_id, status, code, waiter_id, session_credential_hash, session_credential_issued_at) VALUES ($1, $2, 'active', $3, $4, $5, now()) RETURNING id`, [restaurantId, tables[0].id, accessCode, tables[0].assigned_waiter_id, sessionCredentialHash(accessCode)]);
  await client.query(`INSERT INTO session_tables (session_id, table_id, is_primary) SELECT $1, id, id = $2 FROM unnest($3::uuid[]) id`, [created.rows[0].id, tables[0].id, ids]);
  await client.query(`UPDATE tables SET status = 'occupied', current_session_id = $1, access_code = $2, needs_attention = false WHERE restaurant_id = $3 AND id = ANY($4::uuid[])`, [created.rows[0].id, accessCode, restaurantId, ids]);
  await recordTableOperation(client, { restaurantId, actorId: staff?.userId ?? null, operation: source === 'qr' ? 'qr_open' : 'open', tableIds: ids, sessionId: created.rows[0].id, next: { status: 'occupied', waiter_id: tables[0].assigned_waiter_id } });
  return { session_id: created.rows[0].id, code: accessCode, session_access_code: accessCode, tables, reused: false };
}

export async function regenerateCode(client: PoolClient, staff: StaffSession, tableId: string) {
  if (staff.role !== 'admin') throw new TableOperationError('FORBIDDEN');
  const tables = await lockGroup(client, staff.restaurantId, tableId);
  const session = await lockSession(client, staff.restaurantId, tables[0].current_session_id);
  if (!session) throw new TableOperationError('SESSION_NOT_FOUND');
  const accessCode = code();
  await client.query(`UPDATE sessions SET code = $1, session_credential_hash = $2, session_credential_issued_at = now(), session_credential_revoked_at = NULL WHERE id = $3 AND restaurant_id = $4`, [accessCode, sessionCredentialHash(accessCode), session.id, staff.restaurantId]);
  await client.query(`UPDATE tables SET access_code = $1 WHERE restaurant_id = $2 AND current_session_id = $3`, [accessCode, staff.restaurantId, session.id]);
  await recordTableOperation(client, { restaurantId: staff.restaurantId, actorId: staff.userId, operation: 'code_regenerated', tableIds: tableIds(tables), sessionId: session.id });
  return { session_id: session.id, code: accessCode, session_access_code: accessCode, table_ids: tableIds(tables) };
}

export async function createOrUpdateReservation(client: PoolClient, staff: StaffSession, input: ReservationInput, reservationId?: string) {
  if (staff.role === 'kitchen') throw new TableOperationError('FORBIDDEN');
  const ids = parseUuidList(input.table_ids);
  if (typeof input.starts_at !== 'string') throw new TableOperationError('INVALID_INPUT');
  const startsAt = new Date(input.starts_at);
  if (typeof input.customer_name !== 'string' || !input.customer_name.trim() ||
      (!reservationId && !input.customer_contact?.trim()) || !Number.isInteger(input.party_size) ||
      input.party_size < 1 || Number.isNaN(startsAt.valueOf())) throw new TableOperationError('INVALID_INPUT');
  if (input.duration_minutes != null &&
      (!Number.isInteger(input.duration_minutes) || input.duration_minutes < 1 || input.duration_minutes > 1440)) {
    throw new TableOperationError('INVALID_INPUT', 'La duración debe ser de 1 a 1440 minutos.');
  }
  // Take the settings lock before the table and reservation locks. A settings
  // update cannot change the default between checking availability and saving.
  const settings = await client.query<{ reservation_duration_minutes: number }>(
    'SELECT reservation_duration_minutes FROM restaurant_settings WHERE restaurant_id = $1 FOR SHARE', [staff.restaurantId],
  );
  const defaultMinutes = settings.rows[0]?.reservation_duration_minutes ?? 90;
  const explicitEnd = input.duration_minutes === undefined && input.ends_at !== undefined;
  let usesDefault = input.duration_minutes == null && !explicitEnd;
  let durationMs = (input.duration_minutes ?? defaultMinutes) * 60_000;
  let protectsArrival = true;
  // Lock the whole room in a consistent order before the reservation: both the
  // old and new tables must remain stable while a reassignment is committed.
  if (reservationId) {
    parseUuid(reservationId, 'reservation_id');
    await client.query('SELECT id FROM tables WHERE restaurant_id = $1 ORDER BY id FOR UPDATE', [staff.restaurantId]);
    const existing = await client.query<{ status: string; table_ids: string[]; uses_default_duration: boolean; starts_at: Date; ends_at: Date }>(`SELECT r.status, r.uses_default_duration, r.starts_at, r.ends_at, ARRAY(SELECT table_id FROM reservation_tables WHERE reservation_id = r.id) AS table_ids FROM table_reservations r WHERE r.id = $1 AND r.restaurant_id = $2 FOR UPDATE OF r`, [reservationId, staff.restaurantId]);
    if (!existing.rowCount || !['pending', 'confirmed', 'arrived'].includes(existing.rows[0].status)) throw new TableOperationError('RESERVATION_NOT_FOUND');
    if (staff.role === 'waiter') {
      const own = existing.rows[0].table_ids;
      const authorized = await client.query('SELECT 1 FROM tables WHERE restaurant_id = $1 AND id = ANY($2::uuid[]) AND assigned_waiter_id = $3 HAVING count(*) = $4', [staff.restaurantId, own, staff.userId, own.length]);
      if (!own.length || !authorized.rowCount) throw new TableOperationError('FORBIDDEN');
    }
    if (existing.rows[0].status === 'arrived') {
      protectsArrival = false;
      const opened = await client.query(`SELECT 1 FROM table_operation_events WHERE reservation_id = $1 AND restaurant_id = $2
        AND ${openingOperation} AND result = 'success' LIMIT 1`, [reservationId, staff.restaurantId]);
      if (opened.rowCount) throw new TableOperationError('RESERVATION_STATE_INVALID');
    }
    if (input.duration_minutes === undefined && !explicitEnd) {
      const previous = existing.rows[0];
      usesDefault = previous.uses_default_duration;
      if (!usesDefault) durationMs = previous.ends_at.valueOf() - previous.starts_at.valueOf();
    }
  }
  const endsAt = explicitEnd ? new Date(input.ends_at!) : new Date(startsAt.valueOf() + durationMs);
  if (Number.isNaN(endsAt.valueOf()) || endsAt <= startsAt) throw new TableOperationError('INVALID_INPUT');
  const tables = await client.query<{ id: string; capacity: number }>('SELECT id, capacity FROM tables WHERE restaurant_id = $1 AND id = ANY($2::uuid[]) ORDER BY id FOR UPDATE', [staff.restaurantId, ids]);
  if (tables.rowCount !== ids.length) throw new TableOperationError('TABLE_NOT_FOUND');
  if (tables.rows.reduce((sum, table) => sum + table.capacity, 0) < input.party_size) throw new TableOperationError('INVALID_INPUT', 'Las mesas no tienen capacidad suficiente.');
  if (staff.role === 'waiter') {
    const authorized = await client.query(`SELECT 1 FROM tables WHERE restaurant_id = $1 AND id = ANY($2::uuid[]) AND assigned_waiter_id = $3 HAVING count(*) = $4`, [staff.restaurantId, ids, staff.userId, ids.length]);
    if (!authorized.rowCount) throw new TableOperationError('FORBIDDEN');
  }
  const overlap = await reservedTableIds(client, staff.restaurantId, ids, startsAt, endsAt, reservationId, protectsArrival);
  if (overlap.size) throw new TableOperationError('RESERVATION_CONFLICT');
  let id = reservationId;
  const reservationCode = reservationId ? null : code();
  if (id) {
    const updated = await client.query<{ id: string }>(`UPDATE table_reservations SET customer_name = $1, customer_contact = $2, party_size = $3, starts_at = $4, ends_at = $5, status = CASE WHEN status = 'arrived' THEN status ELSE COALESCE($6, status) END, notes = $7, uses_default_duration = $10, updated_at = now() WHERE id = $8 AND restaurant_id = $9 AND status IN ('pending','confirmed','arrived') RETURNING id`, [input.customer_name.trim(), input.customer_contact?.trim() || null, input.party_size, startsAt, endsAt, input.status ?? null, input.notes?.trim() || null, id, staff.restaurantId, usesDefault]);
    if (!updated.rowCount) throw new TableOperationError('RESERVATION_NOT_FOUND');
    await client.query('DELETE FROM reservation_tables WHERE reservation_id = $1', [id]);
  } else {
    const created = await client.query<{ id: string }>(`INSERT INTO table_reservations (restaurant_id, customer_name, customer_contact, party_size, starts_at, ends_at, status, notes, access_code, created_by, uses_default_duration) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`, [staff.restaurantId, input.customer_name.trim(), input.customer_contact?.trim() || null, input.party_size, startsAt, endsAt, input.status ?? 'confirmed', input.notes?.trim() || null, reservationCode, staff.userId, usesDefault]);
    id = created.rows[0].id;
  }
  await client.query('INSERT INTO reservation_tables (reservation_id, table_id) SELECT $1, unnest($2::uuid[])', [id, ids]);
  await recordTableOperation(client, { restaurantId: staff.restaurantId, actorId: staff.userId, operation: reservationId ? 'reservation_updated' : 'reservation_created', tableIds: ids, reservationId: id, next: { starts_at: startsAt.toISOString(), ends_at: endsAt.toISOString(), party_size: input.party_size } });
  const current = await client.query<{ access_code: string | null }>('SELECT access_code FROM table_reservations WHERE id = $1 AND restaurant_id = $2', [id, staff.restaurantId]);
  return { id, table_ids: ids, access_code: current.rows[0]?.access_code ?? null };
}

export async function enterReservationFromQr(client: PoolClient, tableId: string, reservationCode: string, restaurantId: string, openVisit: boolean) {
  const { rows: [candidate] } = await client.query<{ id: string }>(`
    SELECT r.id FROM table_reservations r JOIN reservation_tables rt ON rt.reservation_id = r.id
    WHERE r.restaurant_id = $1 AND rt.table_id = $2 AND r.access_code = $3`,
  [restaurantId, tableId, reservationCode]);
  if (!candidate) throw new TableOperationError('RESERVATION_NOT_FOUND');

  const tables = await lockReservationTables(client, restaurantId, candidate.id, []);
  const { rows: [reservation] } = await client.query<ReservationToSeat & { may_open: boolean; may_arrive: boolean }>(`
    SELECT r.status, r.party_size, r.starts_at, r.access_code,
      ARRAY(SELECT table_id FROM reservation_tables WHERE reservation_id = r.id ORDER BY table_id) AS table_ids,
      statement_timestamp() >= ${protectedReservationStart('r.starts_at')}
        AND (r.ends_at > statement_timestamp() OR (r.status = 'arrived' AND r.waiting_since IS NOT NULL)) AS may_open,
      CASE WHEN r.status = 'arrived' THEN r.ends_at > statement_timestamp() OR r.waiting_since IS NOT NULL
        ELSE r.status IN ('pending', 'confirmed') AND statement_timestamp() <= ${reservationArrivalDeadline('r.starts_at')} END AS may_arrive
    FROM table_reservations r JOIN restaurants venue ON venue.id = r.restaurant_id AND venue.status = 'active'
    LEFT JOIN restaurant_settings settings ON settings.restaurant_id = r.restaurant_id
    WHERE r.id = $1 AND r.restaurant_id = $2 AND r.access_code = $3
    FOR UPDATE OF r`, [candidate.id, restaurantId, reservationCode]);
  if (!reservation?.may_arrive || !reservation.table_ids.includes(tableId) ||
    reservation.table_ids.some(id => !tables.some(table => table.id === id))) {
    throw new TableOperationError('RESERVATION_NOT_FOUND');
  }

  const reservationId = candidate.id;
  if (reservation.status !== 'arrived') {
    await client.query(`UPDATE table_reservations SET status = 'arrived', arrived_at = COALESCE(arrived_at, statement_timestamp()), updated_at = statement_timestamp()
      WHERE id = $1 AND restaurant_id = $2`, [reservationId, restaurantId]);
    await recordTableOperation(client, { restaurantId, actorId: null, operation: 'reservation_arrived', tableIds: reservation.table_ids, reservationId });
  }
  const arrival = { reservation_id: reservationId, arrived: true };
  if (!openVisit || !reservation.may_open || await reservationWasOpened(client, restaurantId, reservationId)) {
    return { arrival };
  }
  try {
    const opened = await openSeatedReservation(client, {
      restaurantId, actorId: null, reservationId, reservation,
      tables: tables.filter(table => reservation.table_ids.includes(table.id)), evaluatedAt: qrReservationClock,
    });
    return { arrival, sessionId: opened.session_id };
  } catch (error) {
    // These checks run before seating writes. Preserve arrival for staff to resolve the conflict.
    if (error instanceof TableOperationError && ['TABLE_UNAVAILABLE', 'GROUP_CONFLICT', 'RESERVATION_CONFLICT'].includes(error.code)) {
      return { arrival };
    }
    throw error;
  }
}

async function reservationSeatingConflicts(
  client: PoolClient, restaurantId: string, reservationId: string, ids: string[], startsAt: string, evaluatedAt: ReservationClock = 'now()',
) {
  if (!ids.length) return [];
  const conflicts = await client.query<{ id: string; table_id: string; earlier_wait: boolean }>(`
    SELECT DISTINCT r.id, rt.table_id, (r.status = 'arrived' AND r.waiting_since IS NOT NULL AND r.starts_at < $4::timestamptz) AS earlier_wait
    FROM table_reservations r JOIN reservation_tables rt ON rt.reservation_id = r.id
    LEFT JOIN restaurant_settings settings ON settings.restaurant_id = r.restaurant_id
    WHERE r.restaurant_id = $1 AND r.id <> $2 AND rt.table_id = ANY($3::uuid[])
      AND ((r.status = 'arrived' AND r.waiting_since IS NOT NULL)
        OR (${protectedReservationStart('r.starts_at')} <= GREATEST($4::timestamptz, ${evaluatedAt})
          AND ${reservationProtectsAfter('r', evaluatedAt, 'settings', evaluatedAt)}))`, [restaurantId, reservationId, ids, startsAt]);
  return conflicts.rows;
}

async function lockReservationTables(client: PoolClient, restaurantId: string, reservationId: string, selectedIds: string[]) {
  // Match the table-first lock order used by table and reservation mutations.
  const { rows } = await client.query<SeatingTable>(`
    SELECT t.id, t.table_number, t.status, t.current_session_id, t.assigned_waiter_id, t.capacity
    FROM tables t WHERE t.restaurant_id = $2 AND (t.id IN (SELECT table_id FROM reservation_tables WHERE reservation_id = $1)
      OR t.id = ANY($3::uuid[]))
    ORDER BY t.id FOR UPDATE OF t`, [reservationId, restaurantId, selectedIds]);
  return rows;
}

async function reservationWasOpened(client: PoolClient, restaurantId: string, reservationId: string) {
  const previous = await client.query(`SELECT 1 FROM table_operation_events WHERE reservation_id = $1 AND restaurant_id = $2 AND ${openingOperation} AND result = 'success' LIMIT 1`, [reservationId, restaurantId]);
  return Boolean(previous.rowCount);
}

export async function seatReservation(client: PoolClient, staff: StaffSession, reservationId: string, alternativeIds?: string[], acceptWaitingConflict = false, initiallySeated?: number) {
  parseUuid(reservationId, 'reservation_id');
  if (staff.role === 'kitchen') throw new TableOperationError('FORBIDDEN');
  const selectedIds = alternativeIds === undefined ? null : parseUuidList(alternativeIds).sort();
  const tables = await lockReservationTables(client, staff.restaurantId, reservationId, selectedIds ?? []);
  const { rows: [reservation] } = await client.query<ReservationToSeat>(`SELECT r.status, r.party_size, r.starts_at, r.access_code, ARRAY(SELECT rt.table_id FROM reservation_tables rt WHERE rt.reservation_id = r.id ORDER BY rt.table_id) AS table_ids FROM table_reservations r WHERE r.id = $1 AND r.restaurant_id = $2 FOR UPDATE OF r`, [reservationId, staff.restaurantId]);
  if (!reservation) throw new TableOperationError('RESERVATION_NOT_FOUND');
  if (reservation.status !== 'arrived') throw new TableOperationError('RESERVATION_STATE_INVALID');
  if (reservation.table_ids.some(id => !tables.some(table => table.id === id))) throw new TableOperationError('TABLE_UNAVAILABLE');
  if (selectedIds && selectedIds.some(id => !tables.some(table => table.id === id))) throw new TableOperationError('TABLE_NOT_FOUND');
  if (await reservationWasOpened(client, staff.restaurantId, reservationId)) throw new TableOperationError('RESERVATION_STATE_INVALID');
  if (staff.role === 'waiter' && tables.some(t => t.assigned_waiter_id !== staff.userId)) throw new TableOperationError('FORBIDDEN');
  return openSeatedReservation(client, {
    restaurantId: staff.restaurantId, actorId: staff.userId, reservationId, reservation, tables, selectedIds, acceptWaitingConflict, initiallySeated,
  });
}

async function openSeatedReservation(client: PoolClient, args: {
  restaurantId: string;
  actorId: string | null;
  reservationId: string;
  reservation: ReservationToSeat;
  tables: SeatingTable[];
  selectedIds?: string[] | null;
  acceptWaitingConflict?: boolean;
  initiallySeated?: number;
  evaluatedAt?: ReservationClock;
}) {
  const { restaurantId, actorId, reservationId, reservation, selectedIds, acceptWaitingConflict, initiallySeated } = args;
  const partySize = reservation.party_size;
  if (initiallySeated !== undefined && (!Number.isInteger(initiallySeated) || initiallySeated < 1 || initiallySeated > partySize)) {
    throw new TableOperationError('INVALID_INPUT', 'La cantidad inicial debe estar entre una persona y el tama?o del grupo.');
  }
  const seatedCount = initiallySeated ?? partySize;
  const tables = selectedIds ? args.tables.filter(table => selectedIds.includes(table.id)) : args.tables;
  if (!tables.length || tables.some(t => t.status !== 'available' || t.current_session_id) || seatingCapacity(tables) < seatedCount) throw new TableOperationError('TABLE_UNAVAILABLE');
  if (new Set(tables.map(table => table.assigned_waiter_id)).size > 1) throw new TableOperationError('GROUP_CONFLICT');
  const ids = tableIds(tables);
  const conflicts = await reservationSeatingConflicts(client, restaurantId, reservationId, ids, reservation.starts_at, args.evaluatedAt);
  const allowEarlierWait = acceptWaitingConflict && selectedIds === null;
  if (conflicts.some(conflict => !allowEarlierWait || !conflict.earlier_wait)) throw new TableOperationError('RESERVATION_CONFLICT');
  if (selectedIds) {
    await client.query('DELETE FROM reservation_tables WHERE reservation_id = $1', [reservationId]);
    await client.query('INSERT INTO reservation_tables (reservation_id, table_id) SELECT $1, unnest($2::uuid[])', [reservationId, ids]);
    await recordTableOperation(client, { restaurantId, actorId, operation: 'reservation_updated', tableIds: ids, reservationId, previous: { table_ids: reservation.table_ids }, next: { table_ids: ids } });
  }
  await client.query('UPDATE table_reservations SET waiting_since = NULL WHERE id = $1 AND restaurant_id = $2', [reservationId, restaurantId]);
  let sessionCode = code();
  while (sessionCode === reservation.access_code) sessionCode = code();
  const created = await client.query<{ id: string }>(`INSERT INTO sessions (restaurant_id, table_id, status, code, waiter_id, session_credential_hash, session_credential_issued_at) VALUES ($1,$2,'active',$3,$4,$5,now()) RETURNING id`, [restaurantId, ids[0], sessionCode, tables[0].assigned_waiter_id, sessionCredentialHash(sessionCode)]);
  const sessionId = created.rows[0].id;
  if (seatedCount < partySize) {
    await client.query('UPDATE sessions SET reservation_guest_limit = $1 WHERE id = $2 AND restaurant_id = $3', [seatedCount, sessionId, restaurantId]);
  }
  await client.query(`INSERT INTO session_tables (session_id, table_id, is_primary) SELECT $1, id, id = $2 FROM unnest($3::uuid[]) id`, [sessionId, ids[0], ids]);
  await client.query(`UPDATE tables SET status = 'occupied', current_session_id = $1, access_code = $2 WHERE restaurant_id = $3 AND id = ANY($4::uuid[])`, [sessionId, sessionCode, restaurantId, ids]);
  await recordTableOperation(client, { restaurantId, actorId, operation: 'open', tableIds: ids, sessionId, reservationId, next: { seated_count: seatedCount, waiting_count: partySize - seatedCount }, metadata: { waiting_conflicts: [...new Set(conflicts.map(conflict => conflict.id))] } });
  return { session_id: sessionId, table_ids: ids, table_numbers: tables.map(table => table.table_number).sort((a, b) => a - b), session_access_code: sessionCode, seated_count: seatedCount, waiting_count: partySize - seatedCount };
}

async function reservationSeatingContext(client: PoolClient, staff: StaffSession, reservationId: string, lock: boolean) {
  parseUuid(reservationId, 'reservation_id');
  if (staff.role === 'kitchen') throw new TableOperationError('FORBIDDEN');
  const tables = (await client.query<SeatingTable>(`
    SELECT id, table_number, status, current_session_id, assigned_waiter_id, capacity
    FROM tables WHERE restaurant_id = $1 ORDER BY id ${lock ? 'FOR UPDATE' : ''}`, [staff.restaurantId])).rows;
  const { rows: [reservation] } = await client.query<SeatingReservation>(`
    SELECT r.status, r.party_size, r.starts_at,
      ARRAY(SELECT rt.table_id FROM reservation_tables rt WHERE rt.reservation_id = r.id) AS table_ids
    FROM table_reservations r WHERE r.id = $1 AND r.restaurant_id = $2 ${lock ? 'FOR UPDATE' : ''}`, [reservationId, staff.restaurantId]);
  if (!reservation) throw new TableOperationError('RESERVATION_NOT_FOUND');
  if (reservation.status !== 'arrived') throw new TableOperationError('RESERVATION_STATE_INVALID');
  const plannedTables = tables.filter(table => reservation.table_ids.includes(table.id));
  if (!plannedTables.length || plannedTables.length !== reservation.table_ids.length) throw new TableOperationError('TABLE_NOT_FOUND');
  if (staff.role === 'waiter' && plannedTables.some(table => table.assigned_waiter_id !== staff.userId)) throw new TableOperationError('FORBIDDEN');
  const { rows: [opening] } = await client.query<{ session_id: string }>(`
    SELECT session_id FROM table_operation_events WHERE reservation_id = $1 AND restaurant_id = $2
      AND ${openingOperation} AND result = 'success' AND session_id IS NOT NULL LIMIT 1`, [reservationId, staff.restaurantId]);
  const { rows: [session] } = await client.query<ActiveSession & { reservation_guest_limit: number | null }>(`
    SELECT id, waiter_id, code, reservation_guest_limit FROM sessions WHERE id = $1 AND restaurant_id = $2 AND status = 'active'
    ${lock ? 'FOR UPDATE' : ''}`, [opening?.session_id ?? null, staff.restaurantId]);
  const sessionTables = session ? tables.filter(table => table.current_session_id === session.id) : [];
  if (opening && (!session || !sessionTables.length)) throw new TableOperationError('RESERVATION_STATE_INVALID');
  if (staff.role === 'waiter' && session && !staffMayOperate(staff, sessionTables, session)) throw new TableOperationError('FORBIDDEN');
  return { tables, reservation, session, sessionTables };
}

function seatingCapacity(tables: SeatingTable[]) {
  return tables.reduce((total, table) => total + table.capacity, 0);
}

function canOfferTable(staff: StaffSession, table: SeatingTable, session?: ActiveSession) {
  if (table.status !== 'available' || table.current_session_id) return false;
  if (staff.role === 'waiter') return table.assigned_waiter_id === staff.userId;
  return !session || table.assigned_waiter_id === null || table.assigned_waiter_id === session.waiter_id;
}

export async function getReservationSeatingOptions(client: PoolClient, staff: StaffSession, reservationId: string) {
  const { tables, reservation, session, sessionTables } = await reservationSeatingContext(client, staff, reservationId, false);
  const candidates = tables.filter(table => canOfferTable(staff, table, session));
  const conflicts = await reservationSeatingConflicts(client, staff.restaurantId, reservationId, tableIds(candidates), reservation.starts_at);
  const protectedIds = new Set(conflicts.map(conflict => conflict.table_id));
  const available = candidates.filter(table => !protectedIds.has(table.id));
  const currentCapacity = seatingCapacity(sessionTables);
  const seatsNeeded = Math.max(0, reservation.party_size - currentCapacity);
  let suggested: SeatingTable[] | null = null;
  if (seatsNeeded) {
    const assignments = session ? [available] : [...new Set(available.map(table => table.assigned_waiter_id))]
      .map(waiterId => available.filter(table => table.assigned_waiter_id === waiterId));
    suggested = assignments.map(group => chooseReservationTables(group, seatsNeeded)).filter(group => group !== null)
      .sort((a, b) => seatingCapacity(a) - seatingCapacity(b) || a.length - b.length)[0] ?? null;
  }
  const seatedCount = session ? session.reservation_guest_limit ?? Math.min(reservation.party_size, currentCapacity) : 0;
  return {
    party_size: reservation.party_size,
    session_id: session?.id ?? null,
    seated_count: seatedCount,
    waiting_count: reservation.party_size - seatedCount,
    available_tables: available.map(({ id, table_number, capacity }) => ({ id, table_number, capacity })).sort((a, b) => a.table_number - b.table_number),
    suggested_table_ids: suggested ? tableIds(suggested) : null,
  };
}

export async function resizeReservationParty(client: PoolClient, staff: StaffSession, reservationId: string, partySize: number) {
  if (!Number.isInteger(partySize) || partySize < 1 || partySize > 100) throw new TableOperationError('INVALID_INPUT', 'Indica una cantidad entre 1 y 100 personas.');
  const { reservation, session, sessionTables } = await reservationSeatingContext(client, staff, reservationId, true);
  if (partySize === reservation.party_size) return { party_size: partySize };
  if (session) {
    const { rows: [guests] } = await client.query<{ count: number }>(`
      SELECT count(*)::int AS count FROM session_users WHERE session_id = $1 AND restaurant_id = $2`, [session.id, staff.restaurantId]);
    if (guests.count > partySize) throw new TableOperationError('INVALID_INPUT', 'El grupo no puede ser menor que las personas inscritas en la sesión.');
    const limit = Math.max(guests.count, Math.min(partySize, session.reservation_guest_limit ?? seatingCapacity(sessionTables)));
    await client.query('UPDATE sessions SET reservation_guest_limit = $1 WHERE id = $2 AND restaurant_id = $3', [limit, session.id, staff.restaurantId]);
  }
  await client.query('UPDATE table_reservations SET party_size = $1, updated_at = now() WHERE id = $2 AND restaurant_id = $3', [partySize, reservationId, staff.restaurantId]);
  await recordTableOperation(client, {
    restaurantId: staff.restaurantId, actorId: staff.userId, operation: 'reservation_updated',
    tableIds: reservation.table_ids, reservationId, sessionId: session?.id,
    previous: { party_size: reservation.party_size }, next: { party_size: partySize }, metadata: { action: 'resize_party' },
  });
  return { party_size: partySize };
}

export async function addReservationSessionTables(client: PoolClient, staff: StaffSession, reservationId: string, requestedIds: string[]) {
  const selectedIds = parseUuidList(requestedIds);
  const { tables, reservation, session, sessionTables } = await reservationSeatingContext(client, staff, reservationId, true);
  if (!session) throw new TableOperationError('RESERVATION_STATE_INVALID');
  const selectedTables = tables.filter(table => selectedIds.includes(table.id));
  if (selectedTables.length !== selectedIds.length) throw new TableOperationError('TABLE_NOT_FOUND');
  const added = selectedTables.filter(table => table.current_session_id !== session.id);
  if (added.some(table => !canOfferTable(staff, table, session))) throw new TableOperationError('TABLE_UNAVAILABLE');
  const addedIds = tableIds(added);
  const conflicts = await reservationSeatingConflicts(client, staff.restaurantId, reservationId, addedIds, reservation.starts_at);
  if (conflicts.length) throw new TableOperationError('RESERVATION_CONFLICT');
  const allTables = [...sessionTables, ...added];
  const previousLimit = session.reservation_guest_limit ?? Math.min(reservation.party_size, seatingCapacity(sessionTables));
  const seatedCount = addedIds.length ? Math.max(previousLimit, Math.min(reservation.party_size, seatingCapacity(allTables))) : previousLimit;
  if (addedIds.length) {
    await client.query('INSERT INTO session_tables (session_id, table_id, is_primary) SELECT $1, unnest($2::uuid[]), false', [session.id, addedIds]);
    await client.query('INSERT INTO reservation_tables (reservation_id, table_id) SELECT $1, unnest($2::uuid[]) ON CONFLICT DO NOTHING', [reservationId, addedIds]);
    await client.query(`UPDATE tables SET status = 'occupied', current_session_id = $1, access_code = $2, assigned_waiter_id = $3
      WHERE restaurant_id = $4 AND id = ANY($5::uuid[])`, [session.id, session.code, session.waiter_id, staff.restaurantId, addedIds]);
    await client.query('UPDATE sessions SET reservation_guest_limit = $1 WHERE id = $2 AND restaurant_id = $3', [seatedCount, session.id, staff.restaurantId]);
    await recordTableOperation(client, {
      restaurantId: staff.restaurantId, actorId: staff.userId, operation: 'reservation_updated',
      tableIds: tableIds(allTables), sessionId: session.id, reservationId,
      previous: { seated_count: previousLimit }, next: { seated_count: seatedCount, waiting_count: reservation.party_size - seatedCount },
      metadata: { action: 'add_session_tables', added_table_ids: addedIds },
    });
  }
  return {
    session_id: session.id, table_ids: tableIds(allTables), table_numbers: allTables.map(table => table.table_number).sort((a, b) => a - b),
    seated_count: seatedCount, waiting_count: reservation.party_size - seatedCount,
  };
}

type ReservationAttempt = { restaurantId: string; tableId: string; origin: string };

const reservationAttemptWindow = "date_trunc('minute', now()) - (extract(minute FROM now())::int % 10) * interval '1 minute'";
const tableAttemptBucket = 'all-origins';

export async function reservationAttemptsBlocked(client: PoolClient, { restaurantId, tableId, origin }: ReservationAttempt) {
  // Take the venue/origin lock first, then the QR-wide lock. Credential verification
  // and failure counting share this transaction, including for parallel scans.
  await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`reservation-origin:${restaurantId}:${origin}`]);
  await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`reservation-table:${tableId}`]);
  const result = await client.query(`
    SELECT 1 FROM table_access_attempts
    WHERE restaurant_id = $1 AND attempt_kind = 'reservation_open' AND window_started_at = ${reservationAttemptWindow}
      AND ((table_id IS NULL AND client_fingerprint_hash = $3 AND attempt_count >= 5)
        OR (table_id = $2 AND client_fingerprint_hash = $4 AND attempt_count >= 20))
    LIMIT 1`, [restaurantId, tableId, origin, tableAttemptBucket]);
  return Boolean(result.rowCount);
}

export async function recordInvalidReservationAttempt(client: PoolClient, { restaurantId, tableId, origin }: ReservationAttempt) {
  await client.query(`
    INSERT INTO table_access_attempts (restaurant_id, table_id, attempt_kind, client_fingerprint_hash, window_started_at)
    VALUES ($1, NULL, 'reservation_open', $3, ${reservationAttemptWindow}),
      ($1, $2, 'reservation_open', $4, ${reservationAttemptWindow})
    ON CONFLICT (restaurant_id, table_id, attempt_kind, client_fingerprint_hash, window_started_at)
    DO UPDATE SET attempt_count = table_access_attempts.attempt_count + 1, last_attempt_at = now()`,
  [restaurantId, tableId, origin, tableAttemptBucket]);
}

export async function recordReservationWarnings(client: PoolClient, restaurantId: string) {
  const warnings = await client.query<{ reservation_id: string; table_ids: string[] }>(`
    INSERT INTO table_reservation_warnings (restaurant_id, reservation_id, table_ids, kind)
    SELECT r.restaurant_id, r.id, array_agg(t.id ORDER BY t.id), 'occupied_at_window'
    FROM table_reservations r
    JOIN restaurant_settings rs ON rs.restaurant_id = r.restaurant_id
    JOIN reservation_tables rt ON rt.reservation_id = r.id
    JOIN tables t ON t.id = rt.table_id AND t.restaurant_id = r.restaurant_id
    WHERE r.restaurant_id = $1 AND r.status IN ('pending', 'confirmed')
      AND now() >= r.starts_at - rs.reservation_early_open_minutes * interval '1 minute'
      AND ${reservationProtectsAfter('r', 'now()', 'rs')} AND t.current_session_id IS NOT NULL
    GROUP BY r.restaurant_id, r.id
    ON CONFLICT (reservation_id, kind) DO NOTHING
    RETURNING reservation_id, table_ids`, [restaurantId]);
  for (const warning of warnings.rows) {
    await recordTableOperation(client, { restaurantId, actorId: null, operation: 'reservation_warning', tableIds: warning.table_ids, reservationId: warning.reservation_id, metadata: { kind: 'occupied_at_window' } });
  }
}

export async function correctReservationArrival(client: PoolClient, staff: StaffSession, reservationId: string, actualArrivalAt: unknown) {
  parseUuid(reservationId, 'id');
  if (staff.role !== 'admin' && staff.role !== 'waiter') throw new TableOperationError('FORBIDDEN');

  const localTime = /^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,6})?)?$/;
  const offsetTime = /(?:Z|[+-]\d\d:[0-5]\d)$/;
  const arrivalError = () => new TableOperationError('INVALID_INPUT', 'Indica una fecha y hora de llegada válidas que ya hayan ocurrido.');
  if (typeof actualArrivalAt !== 'string' || !localTime.test(actualArrivalAt.replace(offsetTime, ''))) throw arrivalError();
  const hasOffset = offsetTime.test(actualArrivalAt);

  await client.query('SELECT 1 FROM restaurant_settings WHERE restaurant_id = $1 FOR SHARE', [staff.restaurantId]);
  const tables = await client.query<LockedTable>(`
    SELECT t.id, t.status, t.current_session_id, t.assigned_waiter_id
    FROM tables t JOIN reservation_tables rt ON rt.table_id = t.id
    WHERE t.restaurant_id = $2 AND rt.reservation_id = $1
    ORDER BY t.id FOR UPDATE OF t`, [reservationId, staff.restaurantId]);
  const reservation = await client.query<{ status: string; arrived_at: Date | null; table_ids: string[] }>(`
    SELECT r.status, r.arrived_at, ARRAY(SELECT rt.table_id FROM reservation_tables rt WHERE rt.reservation_id = r.id ORDER BY rt.table_id) AS table_ids
    FROM table_reservations r WHERE r.id = $1 AND r.restaurant_id = $2 FOR UPDATE OF r`, [reservationId, staff.restaurantId]);
  const current = reservation.rows[0];
  if (!current) throw new TableOperationError('RESERVATION_NOT_FOUND');
  if (current.arrived_at || !['pending', 'confirmed', 'no_show'].includes(current.status)) {
    throw new TableOperationError('RESERVATION_STATE_INVALID');
  }
  if (current.table_ids.some(id => !tables.rows.some(table => table.id === id))) throw new TableOperationError('TABLE_UNAVAILABLE');
  if (!staffMayOperate(staff, tables.rows, null) || (staff.role === 'waiter' && tables.rows.length === 0)) {
    throw new TableOperationError('FORBIDDEN');
  }

  const unavailable = tables.rows.length === 0 || tables.rows.some(table => table.status !== 'available' || table.current_session_id)
    || await hasActiveReservation(client, staff.restaurantId, current.table_ids, reservationId);
  const updated = await client.query<{
    status: 'arrived' | 'no_show'; arrived_at: Date | null; waiting_since: Date | null;
    no_show_at: Date | null; released_at: Date | null; actual_arrival_at: string;
  }>(`
    WITH settings AS (
      SELECT r.id, r.starts_at, COALESCE(s.reservation_timezone, 'America/Bogota') AS timezone,
        COALESCE(s.reservation_no_show_minutes, 30) AS tolerance,
        COALESCE(s.reservation_duration_minutes, 90) AS duration
      FROM table_reservations r LEFT JOIN restaurant_settings s ON s.restaurant_id = r.restaurant_id
      WHERE r.id = $1 AND r.restaurant_id = $2
    ), arrival AS (
      SELECT *, CASE WHEN $4::boolean THEN $3::timestamptz ELSE $3::timestamp AT TIME ZONE timezone END AS actual_at
      FROM settings
    ), correction AS (
      SELECT *, actual_at <= starts_at + tolerance * interval '1 minute' AS on_time
      FROM arrival
      WHERE actual_at <= now() AND ($4 OR actual_at AT TIME ZONE timezone = $3::timestamp)
    )
    UPDATE table_reservations r
    SET status = CASE WHEN correction.on_time THEN 'arrived' ELSE 'no_show' END,
      ends_at = CASE WHEN correction.on_time AND r.uses_default_duration
        THEN r.starts_at + correction.duration * interval '1 minute' ELSE r.ends_at END,
      arrived_at = CASE WHEN correction.on_time THEN correction.actual_at END,
      waiting_since = CASE WHEN correction.on_time AND $5::boolean THEN now() END,
      no_show_at = CASE WHEN NOT correction.on_time THEN COALESCE(r.no_show_at, now()) END,
      released_at = CASE WHEN NOT correction.on_time THEN COALESCE(r.released_at, now()) END,
      updated_at = now()
    FROM correction WHERE r.id = correction.id
    RETURNING r.status, r.arrived_at, r.waiting_since, r.no_show_at, r.released_at,
      to_char(correction.actual_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS actual_arrival_at`,
    [reservationId, staff.restaurantId, actualArrivalAt, hasOffset, unavailable]).catch((error: unknown) => {
      if (isDateTimeInputError(error)) {
        throw arrivalError();
      }
      throw error;
    });
  const correction = updated.rows[0];
  if (!correction) throw arrivalError();

  await recordTableOperation(client, {
    restaurantId: staff.restaurantId, actorId: staff.userId, reservationId, tableIds: current.table_ids,
    operation: correction.status === 'arrived' ? 'reservation_arrived' : 'reservation_updated',
    previous: { status: current.status }, next: { status: correction.status, waiting_since: correction.waiting_since },
    metadata: { source: 'arrival_correction', actual_arrival_at: correction.actual_arrival_at },
  });
  return correction;
}

export async function changeReservationStatus(client: PoolClient, staff: StaffSession, reservationId: string, action: 'confirm' | 'reject' | 'arrive' | 'cancel' | 'no_show' | 'release' | 'wait' | 'withdraw') {
  parseUuid(reservationId, 'id');
  // Register protection in the same table lock order used when a session opens.
  const waitingTables = action === 'wait' ? await client.query<{ id: string }>(`
    SELECT t.id FROM tables t JOIN reservation_tables rt ON rt.table_id = t.id
    WHERE t.restaurant_id = $2 AND rt.reservation_id = $1
    ORDER BY t.id FOR UPDATE OF t`, [reservationId, staff.restaurantId]) : null;
  const reservation = await client.query<{ id: string; status: string; table_ids: string[]; waiting_since: Date | null }>(`
    SELECT r.id, r.status, r.waiting_since, ARRAY(SELECT rt.table_id FROM reservation_tables rt WHERE rt.reservation_id = r.id) AS table_ids
    FROM table_reservations r
    WHERE r.id = $1 AND r.restaurant_id = $2 FOR UPDATE`, [reservationId, staff.restaurantId]);
  if (!reservation.rowCount) throw new TableOperationError('RESERVATION_NOT_FOUND');
  const current = reservation.rows[0];
  if (waitingTables && current.table_ids.some(id => !waitingTables.rows.some(table => table.id === id))) throw new TableOperationError('TABLE_UNAVAILABLE');
  const allowedStates: Record<typeof action, string[]> = {
    confirm: ['pending'], reject: ['pending'], arrive: ['pending', 'confirmed'], cancel: ['pending', 'confirmed'],
    no_show: ['pending', 'confirmed'], release: ['arrived'], wait: ['arrived'], withdraw: ['arrived'],
  };
  if (!allowedStates[action]?.includes(current.status)) throw new TableOperationError('RESERVATION_STATE_INVALID');
  if (action === 'withdraw' && !current.waiting_since || (action === 'release' || action === 'wait') && current.waiting_since) throw new TableOperationError('RESERVATION_STATE_INVALID');
  if (action === 'wait' || action === 'withdraw') {
    const opened = await client.query(`SELECT 1 FROM table_operation_events WHERE reservation_id = $1 AND restaurant_id = $2 AND ${openingOperation} AND result = 'success' LIMIT 1`, [reservationId, staff.restaurantId]);
    if (opened.rowCount) throw new TableOperationError('RESERVATION_STATE_INVALID');
  }
  if (staff.role === 'waiter') {
    const authorized = await client.query(`SELECT 1 FROM tables WHERE restaurant_id = $1 AND id = ANY($2::uuid[]) AND assigned_waiter_id = $3 HAVING count(*) = $4`, [staff.restaurantId, current.table_ids, staff.userId, current.table_ids.length]);
    if (!current.table_ids.length || !authorized.rowCount) throw new TableOperationError('FORBIDDEN');
  }
  const next = action === 'confirm' ? 'confirmed' : action === 'arrive' ? 'arrived' : (action === 'cancel' || action === 'reject') ? 'cancelled' : action === 'no_show' ? 'no_show' : action === 'release' || action === 'withdraw' ? 'completed' : current.status;
  const updated = await client.query(`UPDATE table_reservations SET status = $1, waiting_since = CASE WHEN $2 = 'wait' THEN COALESCE(waiting_since, now()) WHEN $2 = 'withdraw' THEN NULL ELSE waiting_since END, arrived_at = CASE WHEN $2 = 'arrive' THEN now() ELSE arrived_at END, cancelled_at = CASE WHEN $2 IN ('cancel','reject') THEN now() ELSE cancelled_at END, cancelled_by = CASE WHEN $2 IN ('cancel','reject') THEN $3 ELSE cancelled_by END, no_show_at = CASE WHEN $2 = 'no_show' THEN now() ELSE no_show_at END, released_at = CASE WHEN $2 IN ('no_show','release','withdraw') THEN now() ELSE released_at END, updated_at = now() WHERE id = $4 AND restaurant_id = $5 AND ($2 <> 'arrive' OR now() <= starts_at + COALESCE((SELECT reservation_no_show_minutes FROM restaurant_settings WHERE restaurant_id = $5), 30) * interval '1 minute') RETURNING id, status, arrived_at, waiting_since, no_show_at, released_at, cancelled_at`, [next, action, staff.userId, reservationId, staff.restaurantId]);
  if (!updated.rowCount) throw new TableOperationError('RESERVATION_STATE_INVALID');
  const operation = action === 'arrive' ? 'reservation_arrived' : action === 'no_show' ? 'reservation_no_show' : (action === 'cancel' || action === 'reject') ? 'reservation_cancelled' : 'reservation_updated';
  await recordTableOperation(client, { restaurantId: staff.restaurantId, actorId: staff.userId, operation, tableIds: current.table_ids, reservationId, next: { status: next, action } });
  return updated.rows[0];
}

type GroupOperationResult = { table_ids: string[] };

export async function runOncePerTableGroup<T extends GroupOperationResult>(tableIds: string[], operation: (tableId: string) => Promise<T>) {
  const remaining = new Set(tableIds);
  const results: T[] = [];
  while (remaining.size) {
    const tableId = remaining.values().next().value as string;
    const result = await operation(tableId);
    results.push(result);
    result.table_ids.forEach((id) => remaining.delete(id));
  }
  return results;
}
