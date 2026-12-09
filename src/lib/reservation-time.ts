import type { PoolClient } from 'pg';
import { TableOperationError } from './table-operations-types';

export const localReservationMinute = /^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d$/;

const invalidLocalTime = () => new TableOperationError('INVALID_INPUT', 'La fecha u hora no es válida en la zona del restaurante.');

export function isDateTimeInputError(error: unknown) {
  return typeof error === 'object' && error !== null && 'code' in error && ['22007', '22008', '22009'].includes(String(error.code));
}

export async function resolveRestaurantLocalTime(client: PoolClient, restaurantId: string, value: string, lockSettings = false) {
  if (!localReservationMinute.test(value) || value.startsWith('0000-')) throw invalidLocalTime();
  try {
    const result = await client.query<{ instant: Date; valid: boolean; notice_satisfied: boolean }>(`
      SELECT time.instant,
        time.instant >= now() + settings.reservation_minimum_notice_minutes * interval '1 minute' AS notice_satisfied,
        time.instant AT TIME ZONE settings.reservation_timezone = input.local
          AND NOT EXISTS (
            SELECT 1
            FROM (VALUES (-1), (1)) AS days(day_delta)
            CROSS JOIN LATERAL (
              SELECT time.instant + days.day_delta * interval '1 day' AS nearby
            ) sample
            CROSS JOIN LATERAL (
              SELECT (input.local - ((sample.nearby AT TIME ZONE settings.reservation_timezone)
                - (sample.nearby AT TIME ZONE 'UTC'))) AT TIME ZONE 'UTC' AS instant
            ) alternative
            WHERE alternative.instant <> time.instant
              AND alternative.instant AT TIME ZONE settings.reservation_timezone = input.local
          ) AS valid
      FROM restaurant_settings settings
      CROSS JOIN LATERAL (SELECT $2::timestamp AS local) input
      CROSS JOIN LATERAL (SELECT input.local AT TIME ZONE settings.reservation_timezone AS instant) time
      WHERE settings.restaurant_id = $1${lockSettings ? ' FOR SHARE OF settings' : ''}`, [restaurantId, value]);
    const time = result.rows[0];
    if (!time?.valid) throw invalidLocalTime();
    return time;
  } catch (error) {
    if (isDateTimeInputError(error)) throw invalidLocalTime();
    throw error;
  }
}

export async function resolveStaffReservationTime(client: PoolClient, restaurantId: string, value: unknown): Promise<Date> {
  if (typeof value !== 'string') throw invalidLocalTime();
  if (localReservationMinute.test(value)) return (await resolveRestaurantLocalTime(client, restaurantId, value, true)).instant;
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d{1,6})?)?(?:Z|[+-]\d\d:\d\d)$/.test(value) || value.startsWith('0000-')) throw invalidLocalTime();
  const date = new Date(value);
  const day = new Date(`${value.slice(0, 10)}T00:00Z`);
  if (Number.isNaN(date.valueOf()) || Number.isNaN(day.valueOf()) || day.toISOString().slice(0, 10) !== value.slice(0, 10) || value.slice(11, 13) === '24') {
    throw invalidLocalTime();
  }
  return date;
}
