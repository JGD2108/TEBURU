import { NextResponse } from 'next/server';
import { getPoolClient, query } from '@/lib/db';
import { guestTokenLifetimeSeconds, newGuestToken, setGuestCookie } from '@/lib/guest-session';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(request: Request) {
  let client;
  try {
    const { table_id: tableId, code, name } = await request.json();
    if (!uuid.test(tableId) || typeof code !== 'string' || !/^\d{6}$/.test(code) || typeof name !== 'string' || !name.trim()) {
      return NextResponse.json({ error: 'Datos de acceso inválidos' }, { status: 400 });
    }
    const tableResult = await query<{ id: string; restaurant_id: string; access_code: string | null; current_session_id: string | null; status: string }>(
      `SELECT t.id, t.restaurant_id, t.access_code, t.current_session_id, t.status
       FROM tables t JOIN restaurants r ON r.id = t.restaurant_id WHERE t.id = $1 AND r.status = 'active'`, [tableId]
    );
    const table = tableResult.rows[0];
    if (!table) return NextResponse.json({ error: 'Mesa no encontrada' }, { status: 404 });
    if (table.status !== 'occupied' || !table.current_session_id || table.access_code !== code) {
      return NextResponse.json({ error: 'PIN incorrecto o la mesa no está habilitada' }, { status: 403 });
    }

    client = await getPoolClient();
    await client.query('BEGIN');
    const activeSession = await client.query(
      `SELECT id FROM sessions WHERE id = $1 AND status = 'active' FOR UPDATE`, [table.current_session_id]
    );
    if (!activeSession.rowCount) throw new Error('SESSION_CLOSED');
    const guest = await client.query(
      `INSERT INTO session_users (restaurant_id, session_id, name) VALUES ($1, $2, $3) RETURNING id`,
      [table.restaurant_id, table.current_session_id, name.trim().slice(0, 100)]
    );
    const accessToken = newGuestToken();
    await client.query(
      `INSERT INTO guest_access_tokens (session_id, session_user_id, token_hash, expires_at)
       VALUES ($1, $2, encode(digest($3, 'sha256'), 'hex'), now() + ($4::integer * interval '1 second'))`,
      [table.current_session_id, guest.rows[0].id, accessToken, guestTokenLifetimeSeconds()]
    );
    await client.query('COMMIT');
    const response = NextResponse.json({ success: true });
    setGuestCookie(response, accessToken);
    return response;
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => undefined);
    console.error('Table join error:', error);
    return NextResponse.json({ error: 'No se pudo unir a la mesa' }, { status: 500 });
  } finally {
    client?.release();
  }
}
