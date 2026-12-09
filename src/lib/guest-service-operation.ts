import type { PoolClient } from 'pg';
import { NextResponse } from 'next/server';
import { getPoolClient } from '@/lib/db';
import {
  assertSessionCanChange, isServiceId, lockDeliverySessions, readServiceReceipt, ServiceError, writeServiceReceipt,
} from '@/lib/deliveries';
import type { GuestSession } from '@/lib/guest-session';

type OperationResult = { body: object; status?: number };

export async function runGuestServiceOperation(
  guest: GuestSession,
  target: { session_id?: unknown; operation_id?: unknown },
  action: string,
  input: unknown,
  apply: (client: PoolClient) => Promise<OperationResult>,
) {
  if (!isServiceId(target.session_id) || !isServiceId(target.operation_id)) {
    throw new ServiceError(400, 'Falta identificar la sesión y el intento');
  }
  const sessionId = target.session_id.toLowerCase();
  const operationId = target.operation_id.toLowerCase();
  const client = await getPoolClient();
  try {
    await client.query('BEGIN');
    const sessions = await lockDeliverySessions(client, guest.restaurantId, [sessionId]);
    const session = sessions.get(sessionId);
    if (!session || session.id !== guest.sessionId) {
      throw new ServiceError(409, 'La visita cambió. Vuelve a ingresar a la mesa');
    }
    assertSessionCanChange(session);
    const credential = await client.query(
      `SELECT 1 FROM guest_access_tokens gat
       JOIN session_users su ON su.id = gat.session_user_id AND su.session_id = gat.session_id
         AND su.restaurant_id = $4
       JOIN restaurants r ON r.id = su.restaurant_id AND r.status = 'active'
       WHERE gat.id = $1 AND gat.session_id = $2 AND gat.session_user_id = $3
         AND gat.revoked_at IS NULL AND gat.expires_at > statement_timestamp()
       FOR SHARE OF gat, r`, [guest.tokenId, sessionId, guest.guestId, guest.restaurantId],
    );
    if (!credential.rowCount) throw new ServiceError(403, 'El acceso a esta visita ya no está activo');

    const actor = { restaurantId: guest.restaurantId, userId: guest.guestId };
    const key = { sessionId, operationId, targetId: sessionId, action, request: input };
    const receipt = await readServiceReceipt<OperationResult>(client, actor, key);
    const result = receipt ?? await apply(client);
    if (!receipt) await writeServiceReceipt(client, actor, key, result);
    await client.query('COMMIT');
    return NextResponse.json(result.body, { status: result.status ?? 200 });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
