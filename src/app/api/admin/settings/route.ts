import { NextResponse } from 'next/server';
import { isAuthorizationFailure, requireRole } from '@/lib/auth';
import { query } from '@/lib/db';
import { isServiceQuantity } from '@/lib/deliveries';

function optionalMinutes(value: unknown, minimum: number, maximum: number) {
  return value === undefined || (typeof value === 'number' && Number.isInteger(value) && value >= minimum && value <= maximum);
}

export async function GET(request: Request) {
  const staff = await requireRole(request, 'admin');
  if (isAuthorizationFailure(staff)) return staff;
  const { rows } = await query('SELECT * FROM restaurant_settings WHERE restaurant_id = $1', [staff.restaurantId]);
  return NextResponse.json({ data: rows[0] ?? null });
}

export async function PATCH(request: Request) {
  const staff = await requireRole(request, 'admin');
  if (isAuthorizationFailure(staff)) return staff;
  const body = await request.json().catch(() => null);
  if (!body || (body.service_delay_minutes !== undefined && !isServiceQuantity(body.service_delay_minutes))) {
    return NextResponse.json({ error: 'Ajustes inválidos' }, { status: 400 });
  }
  if (typeof body.id !== 'string' || typeof body.name !== 'string' || !body.name.trim() || !Number.isInteger(body.reservation_early_open_minutes) || body.reservation_early_open_minutes < 0 || body.reservation_early_open_minutes > 180 || !Number.isInteger(body.reservation_no_show_minutes) || body.reservation_no_show_minutes < 1 || body.reservation_no_show_minutes > 360) {
    return NextResponse.json({ error: 'Ajustes inválidos' }, { status: 400 });
  }
  if (!optionalMinutes(body.reservation_minimum_notice_minutes, 0, 525600) || !optionalMinutes(body.reservation_duration_minutes, 1, 1440)) {
    return NextResponse.json({ error: 'Anticipación o duración de reserva inválida.' }, { status: 400 });
  }
  const timezone = typeof body.reservation_timezone === 'string' ? body.reservation_timezone.trim() : null;
  if (body.reservation_timezone !== undefined) {
    if (!timezone || timezone.length > 100) return NextResponse.json({ error: 'Zona horaria inválida.' }, { status: 400 });
    try {
      new Intl.DateTimeFormat('es-CO', { timeZone: timezone });
    } catch {
      return NextResponse.json({ error: 'Zona horaria inválida.' }, { status: 400 });
    }
    const validZone = await query('SELECT 1 FROM pg_timezone_names WHERE name = $1', [timezone]);
    if (!validZone.rowCount) return NextResponse.json({ error: 'Zona horaria inválida.' }, { status: 400 });
  }
  const { rows } = await query(
    `UPDATE restaurant_settings SET name = $1, logo_url = $2, primary_color = $3, reservation_early_open_minutes = $4, reservation_no_show_minutes = $5,
       service_delay_minutes = COALESCE($8, service_delay_minutes),
       reservation_timezone = COALESCE($9, reservation_timezone),
       reservation_minimum_notice_minutes = COALESCE($10, reservation_minimum_notice_minutes),
       reservation_duration_minutes = COALESCE($11, reservation_duration_minutes),
       updated_at = now()
     WHERE id = $6 AND restaurant_id = $7 RETURNING *`,
    [body.name.trim(), body.logo_url || null, body.primary_color || null, body.reservation_early_open_minutes, body.reservation_no_show_minutes, body.id, staff.restaurantId,
      body.service_delay_minutes ?? null, timezone, body.reservation_minimum_notice_minutes ?? null, body.reservation_duration_minutes ?? null]
  );
  return rows[0]
    ? NextResponse.json({ data: rows[0] })
    : NextResponse.json({ error: 'Ajustes no encontrados' }, { status: 404 });
}
