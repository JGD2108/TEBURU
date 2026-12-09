import { NextResponse } from 'next/server';
import { isAuthorizationFailure, requireRole } from '@/lib/auth';
import { getPoolClient } from '@/lib/db';
import { isServiceId, ServiceError } from '@/lib/deliveries';
import type { PoolClient } from 'pg';

function courseName(value: unknown) {
  const name = typeof value === 'string' ? value.trim() : '';
  return name.length && name.length <= 80 ? name : null;
}

async function editCourses(request: Request, change: (client: PoolClient, restaurantId: string, body: Record<string, unknown>) => Promise<NextResponse>) {
  const staff = await requireRole(request, 'admin');
  if (isAuthorizationFailure(staff)) return staff;
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: 'Tiempo de servicio inválido' }, { status: 400 });
  }

  const client = await getPoolClient();
  try {
    await client.query('BEGIN');
    await client.query('SELECT id FROM restaurants WHERE id = $1 FOR NO KEY UPDATE', [staff.restaurantId]);
    const response = await change(client, staff.restaurantId, body);
    await client.query('COMMIT');
    return response;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    if (error instanceof ServiceError) return NextResponse.json({ error: error.message }, { status: error.status });
    if ((error as { code?: string }).code === '23505') {
      return NextResponse.json({ error: 'Ya existe un tiempo de servicio con ese nombre' }, { status: 409 });
    }
    throw error;
  } finally {
    client.release();
  }
}

export async function POST(request: Request) {
  return editCourses(request, async (client, restaurantId, body) => {
    const name = courseName(body.name);
    if (!name) throw new ServiceError(400, 'Escribe un nombre válido para el tiempo de servicio');
    const { rows: [course] } = await client.query(
      `INSERT INTO service_courses (restaurant_id, name, sort_order)
       SELECT $1, $2, COALESCE(MAX(sort_order) + 1, 0) FROM service_courses WHERE restaurant_id = $1
       RETURNING id, name, sort_order, false AS is_default`,
      [restaurantId, name],
    );
    return NextResponse.json({ data: course }, { status: 201 });
  });
}

export async function PATCH(request: Request) {
  return editCourses(request, async (client, restaurantId, body) => {
    if (Array.isArray(body.ids)) {
      if (!body.ids.length || !body.ids.every(isServiceId)) {
        throw new ServiceError(400, 'Secuencia de servicio inválida');
      }
      const ids = body.ids.map((id: string) => id.toLowerCase());
      const { rows } = await client.query<{ id: string }>('SELECT id FROM service_courses WHERE restaurant_id = $1', [restaurantId]);
      const owned = new Set(rows.map(({ id }) => id));
      if (ids.length !== owned.size || new Set(ids).size !== owned.size || ids.some((id: string) => !owned.has(id))) {
        throw new ServiceError(409, 'Cambiaron los tiempos de servicio. Actualiza el menú');
      }
      await client.query(
        `UPDATE service_courses
         SET sort_order = positions.position::int - 1
         FROM unnest($2::uuid[]) WITH ORDINALITY AS positions(id, position)
         WHERE service_courses.restaurant_id = $1 AND service_courses.id = positions.id`,
        [restaurantId, ids],
      );
      return NextResponse.json({ success: true });
    }

    const name = courseName(body.name);
    if (!isServiceId(body.id) || !name) throw new ServiceError(400, 'Tiempo de servicio inválido');
    const { rows: [course] } = await client.query(
      `UPDATE service_courses SET name = $3
       WHERE restaurant_id = $1 AND id = $2 AND id <> restaurant_id
       RETURNING id, name, sort_order, false AS is_default`,
      [restaurantId, body.id, name],
    );
    if (!course) throw new ServiceError(409, 'Este tiempo de servicio no se puede editar');
    return NextResponse.json({ data: course });
  });
}
