import { NextResponse } from 'next/server';
import { readJsonObject } from '@/lib/api-response';
import { isAuthorizationFailure, requireRole } from '@/lib/auth';
import { getPoolClient } from '@/lib/db';
import {
  assertAssignmentRevision, assertServiceActor, isServiceId, isServiceRevision,
  lockDeliverySessions, ServiceError, staffMayAccessLockedSession,
} from '@/lib/deliveries';
import { rotateGuestRecoveryCode } from '@/lib/guest-recovery';
import { recordTableOperation } from '@/lib/table-operations';

const noStore = { 'Cache-Control': 'no-store' };

function missing() {
  return NextResponse.json({ error: 'No se encontró el perfil o la sesión activa.' }, { status: 404, headers: noStore });
}

async function handleStaffRecovery(request: Request, action: 'list' | 'reset') {
  const staff = await requireRole(request, 'waiter');
  if (isAuthorizationFailure(staff)) return staff;

  const input = action === 'list'
    ? Object.fromEntries(new URL(request.url).searchParams)
    : await readJsonObject(request);
  const { table_id, session_id, assignment_revision, recovery_id, verbally_confirmed } = input ?? {};
  if (!isServiceId(table_id) || !isServiceId(session_id) || !isServiceRevision(assignment_revision) ||
      (action === 'reset' && (verbally_confirmed !== true || typeof recovery_id !== 'string' || !/^[A-F0-9]{12}$/.test(recovery_id)))) {
    return NextResponse.json({ error: 'Datos de recuperación inválidos.' }, { status: 400, headers: noStore });
  }

  let client;
  try {
    client = await getPoolClient();
    await client.query('BEGIN');
    await assertServiceActor(client, staff);
    const sessionId = session_id.toLowerCase();
    const sessions = await lockDeliverySessions(client, staff.restaurantId, [sessionId]);
    const session = sessions.get(sessionId);
    if (!session || session.status !== 'active' || !session.tables.some(({ id }) => id === table_id.toLowerCase()) ||
        !staffMayAccessLockedSession(staff, session)) {
      await client.query('ROLLBACK');
      return missing();
    }
    assertAssignmentRevision(session, assignment_revision);

    if (action === 'list') {
      const { rows } = await client.query<{ name: string; recovery_id: string }>(`
        SELECT guest.name, credential.recovery_id
        FROM session_users guest
        JOIN guest_recovery_credentials credential ON credential.session_user_id = guest.id
        WHERE guest.session_id = $1 AND guest.restaurant_id = $2
        ORDER BY guest.name, credential.recovery_id`, [sessionId, staff.restaurantId]);
      await client.query('COMMIT');
      return NextResponse.json({ data: rows }, { headers: noStore });
    }

    const { rows: [guest] } = await client.query<{ id: string }>(`
      SELECT guest.id
      FROM session_users guest
      JOIN guest_recovery_credentials credential ON credential.session_user_id = guest.id
      WHERE guest.session_id = $1 AND guest.restaurant_id = $2 AND credential.recovery_id = $3`,
    [sessionId, staff.restaurantId, recovery_id]);
    const code = guest ? await rotateGuestRecoveryCode(client, { sessionId, guestId: guest.id }) : null;
    if (!guest || code === null) {
      await client.query('ROLLBACK');
      return missing();
    }

    await recordTableOperation(client, {
      restaurantId: staff.restaurantId,
      actorId: staff.userId,
      operation: 'guest_recovery_reset',
      tableIds: session.tables.map(({ id }) => id),
      sessionId,
      metadata: { session_user_id: guest.id },
    });
    await client.query('COMMIT');
    return NextResponse.json({ code }, { headers: noStore });
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => undefined);
    if (error instanceof ServiceError) {
      return NextResponse.json({ error: error.message }, { status: error.status, headers: noStore });
    }
    return NextResponse.json({ error: 'No se pudo completar la recuperación.' }, { status: 500, headers: noStore });
  } finally {
    client?.release();
  }
}

export async function GET(request: Request) {
  return handleStaffRecovery(request, 'list');
}

export async function POST(request: Request) {
  return handleStaffRecovery(request, 'reset');
}
