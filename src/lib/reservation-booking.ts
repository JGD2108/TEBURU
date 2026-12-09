import { randomBytes, randomInt } from 'node:crypto';
import { managementHash } from './reservation-management';
import type { PoolClient } from 'pg';
import { chooseReservationTables, reservedTableIds, type ReservationTable } from '@/lib/reservation-availability';
import { recordTableOperation } from '@/lib/table-operations';
import { TableOperationError } from '@/lib/table-operations-types';
import { localReservationMinute, resolveRestaurantLocalTime } from './reservation-time';

type BookingInput = { slug: string; starts_at: string; party_size: number; customer_name?: string; customer_contact?: string; table_ids?: string[] };
type Restaurant = { id: string; name: string; reservation_timezone: string; reservation_duration_minutes: number };

export async function reservationProposal(client: PoolClient, input: BookingInput, lock = false) {
  if (typeof input.slug !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(input.slug) || typeof input.starts_at !== 'string' || !localReservationMinute.test(input.starts_at) || !Number.isInteger(input.party_size) || input.party_size < 1 || input.party_size > 100) throw new TableOperationError('INVALID_INPUT');
  const restaurant = await client.query<Restaurant>(`SELECT r.id, r.name, s.reservation_timezone, s.reservation_duration_minutes
    FROM restaurants r JOIN restaurant_settings s ON s.restaurant_id = r.id
    WHERE r.slug = $1 AND r.status = 'active' FOR SHARE OF s`, [input.slug]);
  const settings = restaurant.rows[0];
  if (!settings) throw new TableOperationError('TABLE_NOT_FOUND');
  const time = await resolveRestaurantLocalTime(client, settings.id, input.starts_at);
  if (!time.notice_satisfied) throw new TableOperationError('INVALID_INPUT', 'La fecha no cumple la anticipación mínima.');
  const venue = {
    ...settings, starts_at: time.instant,
    ends_at: new Date(time.instant.valueOf() + settings.reservation_duration_minutes * 60_000),
  };
  // Lock the same table rows, in the same order, as staff booking. This makes
  // the subsequent overlap query see any booking committed while we waited.
  if (lock) await client.query('SELECT id FROM tables WHERE restaurant_id = $1 ORDER BY id FOR UPDATE', [venue.id]);
  const tables = await client.query<ReservationTable>(`SELECT t.id, t.capacity, t.table_number FROM tables t WHERE t.restaurant_id = $1 ORDER BY t.id`, [venue.id]);
  const occupied = await reservedTableIds(client, venue.id, tables.rows.map(table => table.id), venue.starts_at, venue.ends_at);
  return { venue, tables: chooseReservationTables(tables.rows.filter(table => !occupied.has(table.id)), input.party_size) };
}

export async function reservationAlternatives(client: PoolClient, input: BookingInput) {
  const alternatives: { starts_at: string; tables: ReservationTable[] }[] = [];
  for (const minutes of [30, 60, 90, 120, 180]) {
    const local = new Date(`${input.starts_at}:00Z`);
    local.setUTCMinutes(local.getUTCMinutes() + minutes);
    const starts_at = local.toISOString().slice(0, 16);
    try {
      const option = await reservationProposal(client, { ...input, starts_at });
      if (option.tables) alternatives.push({ starts_at, tables: option.tables });
      if (alternatives.length === 3) break;
    } catch (error) {
      // A valid starting time can still lead to suggestions inside a clock change.
      if (!(error instanceof TableOperationError && error.code === 'INVALID_INPUT')) throw error;
    }
  }
  return alternatives;
}

export async function createPublicReservation(client: PoolClient, input: BookingInput) {
  if (typeof input.customer_name !== 'string' || !input.customer_name.trim() || input.customer_name.length > 100 || typeof input.customer_contact !== 'string' || !input.customer_contact.trim() || input.customer_contact.length > 100 || !Array.isArray(input.table_ids) || !input.table_ids.length) throw new TableOperationError('INVALID_INPUT');
  const proposal = await reservationProposal(client, input, true);
  const current = proposal.tables?.map(t => t.id).sort() ?? [];
  const requested = [...new Set(input.table_ids)].sort();
  if (current.length !== requested.length || current.some((id, index) => id !== requested[index])) {
    return { conflict: true as const, proposal, alternatives: await reservationAlternatives(client, input) };
  }
  const managementToken = randomBytes(32).toString('hex');
  const accessCode = randomInt(0, 1_000_000).toString().padStart(6, '0');
  const result = await client.query<{ id: string }>(`INSERT INTO table_reservations (restaurant_id, customer_name, customer_contact, party_size, starts_at, ends_at, status, access_code, management_token_hash, uses_default_duration)
    VALUES ($1,$2,$3,$4,$5,$6,'pending',$7,$8,true) RETURNING id`, [proposal.venue.id, input.customer_name.trim(), input.customer_contact.trim(), input.party_size, proposal.venue.starts_at, proposal.venue.ends_at, accessCode, managementHash(managementToken)]);
  const id = result.rows[0].id;
  await client.query('INSERT INTO reservation_tables (reservation_id, table_id) SELECT $1, unnest($2::uuid[])', [id, current]);
  await recordTableOperation(client, { restaurantId: proposal.venue.id, actorId: null, operation: 'reservation_created', tableIds: current, reservationId: id, metadata: { source: 'customer' } });
  return { conflict: false as const, id, access_code: accessCode, management_token: managementToken, proposal };
}
