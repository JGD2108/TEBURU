import { NextResponse } from 'next/server';
import { isAuthorizationFailure, requireRole } from '@/lib/auth';
import { query } from '@/lib/db';

export async function GET(request: Request) {
  const staff = await requireRole(request, 'admin');
  if (isAuthorizationFailure(staff)) return staff;
  const [tables, orders, attention, waiters] = await Promise.all([
    query<{ total: string; occupied: string }>(`SELECT count(*)::text AS total, count(*) FILTER (WHERE status = 'occupied')::text AS occupied FROM tables WHERE restaurant_id = $1`, [staff.restaurantId]),
    query<{ count: string }>(`SELECT count(DISTINCT o.id)::text AS count FROM orders o JOIN sessions s ON s.id = o.session_id AND s.restaurant_id = o.restaurant_id JOIN tables t ON t.current_session_id = s.id AND t.restaurant_id = s.restaurant_id WHERE o.restaurant_id = $1 AND s.status = 'active' AND o.status IN ('pending','preparing','ready')`, [staff.restaurantId]),
    query<{ count: string }>(`SELECT count(*)::text AS count FROM tables WHERE restaurant_id = $1 AND needs_attention = true`, [staff.restaurantId]),
    query<{ count: string }>(`SELECT count(*)::text AS count FROM staff WHERE restaurant_id = $1 AND role = 'waiter' AND is_active = true`, [staff.restaurantId]),
  ]);
  return NextResponse.json({ metrics: { tables_total: Number(tables.rows[0]?.total ?? 0), tables_occupied: Number(tables.rows[0]?.occupied ?? 0), active_orders: Number(orders.rows[0]?.count ?? 0), attention_tables: Number(attention.rows[0]?.count ?? 0), active_waiters: Number(waiters.rows[0]?.count ?? 0) } });
}

export async function PATCH(request: Request) {
  const staff = await requireRole(request, 'admin');
  if (isAuthorizationFailure(staff)) return staff;
  const body = await request.json();
  if (typeof body.table_id !== 'string' || typeof body.needs_attention !== 'boolean') return NextResponse.json({ error: 'El resumen ya no admite acciones de mesa. Usa Operación y Reservas.' }, { status: 400 });
  return NextResponse.json({ error: 'El resumen ya no admite acciones de mesa. Usa Operación y Reservas.' }, { status: 410 });
}
