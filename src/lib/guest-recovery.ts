import { randomInt } from 'node:crypto';
import type { PoolClient } from 'pg';

/** The caller holds the visit lock in the same transaction as the replacement. */
export async function rotateGuestRecoveryCode(client: PoolClient, input: { sessionId: string; guestId: string }) {
  const { rows: [credential] } = await client.query<{ code: string }>(`
    SELECT credential.code
    FROM guest_recovery_credentials credential
    JOIN session_users guest ON guest.id = credential.session_user_id
    WHERE guest.id = $1 AND guest.session_id = $2
    FOR UPDATE OF credential`, [input.guestId, input.sessionId]);
  if (!credential) return null;

  const candidate = randomInt(9999);
  const code = String(candidate >= Number(credential.code) ? candidate + 1 : candidate).padStart(4, '0');
  await client.query('UPDATE guest_recovery_credentials SET code = $1 WHERE session_user_id = $2', [code, input.guestId]);
  await client.query(`
    UPDATE guest_access_tokens SET revoked_at = now()
    WHERE session_user_id = $1 AND session_id = $2 AND revoked_at IS NULL`, [input.guestId, input.sessionId]);
  return code;
}
