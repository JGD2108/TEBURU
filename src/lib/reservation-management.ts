import { createHash } from 'node:crypto';
import type { PoolClient } from 'pg';
import { chooseReservationTables, reservedTableIds, type ReservationTable } from './reservation-availability';
import { recordTableOperation } from './table-operations';
import { TableOperationError } from './table-operations-types';

export function managementHash(token: string) { return createHash('sha256').update(token).digest('hex'); }
type Input = { token: string; action: 'view' | 'cancel' | 'change'; starts_at?: string; party_size?: number };
export async function managePublicReservation(client: PoolClient, input: Input) {
  if (typeof input.token !== 'string' || !/^[a-f0-9]{64}$/.test(input.token)) throw new TableOperationError('RESERVATION_NOT_FOUND');
  const hash = managementHash(input.token);
  const found = await client.query<{ id: string; restaurant_id: string }>('SELECT id, restaurant_id FROM table_reservations WHERE management_token_hash = $1', [hash]);
  if (!found.rowCount) throw new TableOperationError('RESERVATION_NOT_FOUND');
  const { id, restaurant_id: restaurantId } = found.rows[0];
  await client.query('SELECT 1 FROM restaurant_settings WHERE restaurant_id = $1 FOR SHARE', [restaurantId]);
  await client.query('SELECT id FROM tables WHERE restaurant_id = $1 ORDER BY id FOR UPDATE', [restaurantId]);
  const locked = await client.query<{ status: string; party_size: number; starts_at_local: string; starts_at: Date; ends_at: Date; table_ids: string[] }>(`SELECT r.status, r.party_size, r.starts_at, r.ends_at, to_char(r.starts_at AT TIME ZONE s.reservation_timezone, 'YYYY-MM-DD"T"HH24:MI') AS starts_at_local, ARRAY(SELECT table_id FROM reservation_tables WHERE reservation_id = r.id ORDER BY table_id) AS table_ids FROM table_reservations r JOIN restaurant_settings s ON s.restaurant_id = r.restaurant_id WHERE r.id = $1 AND r.management_token_hash = $2 FOR UPDATE OF r`, [id, hash]);
  const current = locked.rows[0];
  if (!current) throw new TableOperationError('RESERVATION_NOT_FOUND');
  if (input.action === 'view') return { status: current.status, party_size: current.party_size, starts_at: current.starts_at_local };
  if (!['pending', 'confirmed'].includes(current.status)) throw new TableOperationError('RESERVATION_STATE_INVALID');
  if (input.action === 'cancel') {
    await client.query("UPDATE table_reservations SET status = 'cancelled', cancelled_at = now(), updated_at = now() WHERE id = $1", [id]);
    await recordTableOperation(client, { restaurantId, actorId: null, operation: 'reservation_cancelled', tableIds: current.table_ids, reservationId: id, metadata: { source: 'customer' } });
    return { status: 'cancelled' };
  }
  if (input.action !== 'change' || !Number.isInteger(input.party_size) || input.party_size! < 1 || input.party_size! > 100 || typeof input.starts_at !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(input.starts_at)) throw new TableOperationError('INVALID_INPUT');
  const time = await client.query<{ starts_at: Date; ends_at: Date; valid: boolean; permitted: boolean }>(`SELECT ($2::timestamp AT TIME ZONE s.reservation_timezone) AS starts_at, ($2::timestamp AT TIME ZONE s.reservation_timezone) + ($3::timestamptz - $4::timestamptz) AS ends_at, (($2::timestamp AT TIME ZONE s.reservation_timezone) AT TIME ZONE s.reservation_timezone) = $2::timestamp AS valid, ($2::timestamp AT TIME ZONE s.reservation_timezone) >= now() + s.reservation_minimum_notice_minutes * interval '1 minute' AS permitted FROM restaurant_settings s WHERE s.restaurant_id = $1`, [restaurantId, input.starts_at, current.ends_at, current.starts_at]);
  const when = time.rows[0];
  if (!when?.valid || (input.starts_at !== current.starts_at_local && !when.permitted)) throw new TableOperationError('INVALID_INPUT', 'La fecha no cumple la anticipación mínima.');
  const tables = await client.query<ReservationTable>('SELECT id, capacity, table_number FROM tables WHERE restaurant_id = $1 ORDER BY id', [restaurantId]);
  const occupied = await reservedTableIds(client, restaurantId, tables.rows.map(t => t.id), when.starts_at, when.ends_at, id);
  const selected = chooseReservationTables(tables.rows.filter(t => !occupied.has(t.id)), input.party_size!);
  if (!selected) throw new TableOperationError('RESERVATION_CONFLICT', 'No hay disponibilidad para ese cambio. Tu reserva sigue igual.');
  const ids = selected.map(t => t.id);
  await client.query('UPDATE table_reservations SET party_size = $1, starts_at = $2, ends_at = $3, updated_at = now() WHERE id = $4', [input.party_size, when.starts_at, when.ends_at, id]);
  await client.query('DELETE FROM reservation_tables WHERE reservation_id = $1', [id]);
  await client.query('INSERT INTO reservation_tables (reservation_id, table_id) SELECT $1, unnest($2::uuid[])', [id, ids]);
  await recordTableOperation(client, { restaurantId, actorId: null, operation: 'reservation_updated', tableIds: ids, reservationId: id, previous: { party_size: current.party_size, starts_at: current.starts_at, table_ids: current.table_ids }, next: { party_size: input.party_size, starts_at: when.starts_at, table_ids: ids }, metadata: { source: 'customer' } });
  return { status: current.status, party_size: input.party_size, starts_at: input.starts_at };
}
