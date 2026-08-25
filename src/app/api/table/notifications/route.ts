import { NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { isAuthorizationFailure, requireRole } from '@/lib/auth';

export async function GET(request: Request) {
  const staff = await requireRole(request, 'waiter'); if (isAuthorizationFailure(staff)) return staff;
  const { rows } = await query(`SELECT id, table_ids, session_id, kind, created_at FROM table_assignment_notifications WHERE restaurant_id = $1 AND recipient_staff_id = $2 AND read_at IS NULL ORDER BY created_at ASC LIMIT 100`, [staff.restaurantId, staff.userId]);
  return NextResponse.json({ success: true, data: rows });
}

export async function PATCH(request: Request) {
  const staff = await requireRole(request, 'waiter'); if (isAuthorizationFailure(staff)) return staff;
  const { notification_ids } = await request.json();
  if (!Array.isArray(notification_ids) || notification_ids.some((id) => typeof id !== 'string')) return NextResponse.json({ error: 'Notificaciones inválidas', code: 'INVALID_INPUT' }, { status: 400 });
  await query(`UPDATE table_assignment_notifications SET read_at = now() WHERE restaurant_id = $1 AND recipient_staff_id = $2 AND id = ANY($3::uuid[])`, [staff.restaurantId, staff.userId, notification_ids]);
  return NextResponse.json({ success: true });
}
