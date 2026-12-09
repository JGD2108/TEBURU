import { createHash } from 'node:crypto';
import type { PoolClient } from 'pg';

const maxOriginFailures = 5;
const maxSessionFailures = 20;
const windowSeconds = 600;

export function tableAccessOriginHash(request: Request) {
  const forwarded = request.headers.get('x-vercel-forwarded-for') ?? request.headers.get('x-forwarded-for');
  const ip = forwarded?.split(',')[0]?.trim() || 'unknown';
  return createHash('sha256').update(`${process.env.TABLE_ACCESS_RATE_LIMIT_SALT ?? 'table-access'}:${ip}`).digest('hex');
}

/** The caller holds the session lock while reading the limit and recording a failure. */
export async function guestAccessAttempts(
  client: PoolClient, sessionId: string, request: Request, purpose: 'pin' | 'recovery',
) {
  // Preserve existing PIN counters and give recovery its own budget in the same table.
  const prefix = purpose === 'recovery' ? 'recovery:' : '';
  const origin = prefix + tableAccessOriginHash(request);
  const values = [sessionId, [origin, prefix + 'all-origins'], windowSeconds];
  const { rows: failures } = await client.query<{ origin_hash: string; failures: number }>(`
    SELECT origin_hash, failures FROM guest_session_pin_attempts
    WHERE session_id = $1 AND origin_hash = ANY($2::text[])
      AND window_started_at > statement_timestamp() - ($3::integer * interval '1 second')`, values);
  return {
    limited: failures.some((bucket) => bucket.failures >= (bucket.origin_hash === origin ? maxOriginFailures : maxSessionFailures)),
    retryAfter: String(windowSeconds),
    recordFailure: () => client.query(`
      INSERT INTO guest_session_pin_attempts (session_id, origin_hash, window_started_at)
      SELECT $1, unnest($2::text[]), statement_timestamp()
      ON CONFLICT (session_id, origin_hash) DO UPDATE SET
        failures = CASE WHEN guest_session_pin_attempts.window_started_at > EXCLUDED.window_started_at - ($3::integer * interval '1 second')
          THEN guest_session_pin_attempts.failures + 1 ELSE 1 END,
        window_started_at = CASE WHEN guest_session_pin_attempts.window_started_at > EXCLUDED.window_started_at - ($3::integer * interval '1 second')
          THEN guest_session_pin_attempts.window_started_at ELSE EXCLUDED.window_started_at END`, values),
  };
}
