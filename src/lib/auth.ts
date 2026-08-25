import { createClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';
import { query } from '@/lib/db';

export const staffRoles = ['admin', 'waiter', 'kitchen'] as const;
export type StaffRole = (typeof staffRoles)[number];

export type StaffSession = { userId: string; name: string; role: StaffRole; restaurantId: string; isPlatformAdmin: boolean };

function authClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) throw new Error('Supabase Auth is not configured.');
  return createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
}

export async function requireAuthenticatedUser(request: Request) {
  const token = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  if (!token) return NextResponse.json({ error: 'Autenticación requerida' }, { status: 401 });
  try {
    const { data: { user }, error } = await authClient().auth.getUser(token);
    return error || !user ? NextResponse.json({ error: 'Sesión inválida' }, { status: 401 }) : user;
  } catch {
    return NextResponse.json({ error: 'No se pudo validar la sesión' }, { status: 401 });
  }
}

export async function requireStaff(request: Request): Promise<StaffSession | NextResponse> {
  const user = await requireAuthenticatedUser(request);
  if (user instanceof NextResponse) return user;
  try {
    const requestedRestaurantId = request.headers.get('x-restaurant-id');
    const platformAdmin = await query<{ is_platform_admin: boolean }>(
      'SELECT EXISTS (SELECT 1 FROM platform_admins WHERE user_id = $1) AS is_platform_admin',
      [user.id]
    );
    const isPlatformAdmin = platformAdmin.rows[0]?.is_platform_admin ?? false;

    if (isPlatformAdmin && requestedRestaurantId) {
      const restaurant = await query<{ id: string }>(
        "SELECT id FROM restaurants WHERE id = $1 AND status = 'active'",
        [requestedRestaurantId]
      );
      if (!restaurant.rows[0]) return NextResponse.json({ error: 'Restaurante no disponible' }, { status: 404 });
      return {
        userId: user.id,
        name: 'Soporte Teburu',
        role: 'admin',
        restaurantId: restaurant.rows[0].id,
        isPlatformAdmin: true,
      };
    }

    const { rows } = await query<{ user_id: string; name: string; role: StaffRole; restaurant_id: string; is_platform_admin: boolean }>(
      `SELECT s.user_id, s.name, s.role, s.restaurant_id,
        EXISTS (SELECT 1 FROM platform_admins pa WHERE pa.user_id = s.user_id) AS is_platform_admin
       FROM staff s JOIN restaurants r ON r.id = s.restaurant_id
       WHERE s.user_id = $1 AND r.status = 'active' ORDER BY s.created_at LIMIT 1`, [user.id]
    );
    if (!rows[0]) return NextResponse.json({ error: 'Personal no autorizado' }, { status: 403 });
    return { userId: rows[0].user_id, name: rows[0].name, role: rows[0].role, restaurantId: rows[0].restaurant_id, isPlatformAdmin: rows[0].is_platform_admin };
  } catch (error) {
    console.error('Staff authorization error:', error);
    return NextResponse.json({ error: 'No se pudo validar la sesión' }, { status: 401 });
  }
}

export async function requirePlatformAdmin(request: Request): Promise<StaffSession | NextResponse> {
  const user = await requireAuthenticatedUser(request);
  if (user instanceof NextResponse) return user;
  const admin = await query<{ user_id: string }>('SELECT user_id FROM platform_admins WHERE user_id = $1', [user.id]);
  if (!admin.rows[0]) return NextResponse.json({ error: 'Acceso de plataforma requerido' }, { status: 403 });
  return { userId: user.id, name: user.email ?? 'Administrador de plataforma', role: 'admin', restaurantId: '', isPlatformAdmin: true };
}

/**
 * Platform-only operations must name their tenant explicitly.  Falling back to
 * a platform user's staff restaurant would make a destructive request depend
 * on an incidental staff record instead of the restaurant selected in the UI.
 */
export async function requirePlatformRestaurantScope(request: Request): Promise<StaffSession | NextResponse> {
  const platform = await requirePlatformAdmin(request);
  if (platform instanceof NextResponse) return platform;
  const restaurantId = request.headers.get('x-restaurant-id');
  if (!restaurantId) return NextResponse.json({ error: 'Selecciona un restaurante antes de continuar.' }, { status: 400 });
  const restaurant = await query<{ id: string }>("SELECT id FROM restaurants WHERE id = $1 AND status = 'active'", [restaurantId]);
  if (!restaurant.rows[0]) return NextResponse.json({ error: 'Restaurante no disponible' }, { status: 404 });
  return { ...platform, restaurantId: restaurant.rows[0].id };
}

export async function requireRole(request: Request, ...roles: StaffRole[]): Promise<StaffSession | NextResponse> {
  const staff = await requireStaff(request);
  if (staff instanceof NextResponse) return staff;
  return roles.includes(staff.role)
    ? staff
    : NextResponse.json({ error: 'No tienes permiso para esta operación' }, { status: 403 });
}

export function isAuthorizationFailure(value: unknown): value is NextResponse {
  return value instanceof NextResponse;
}
