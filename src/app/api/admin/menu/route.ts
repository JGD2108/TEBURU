import { NextResponse } from 'next/server';
import { isAuthorizationFailure, requireRole } from '@/lib/auth';
import { query } from '@/lib/db';
import { isServiceId } from '@/lib/deliveries';

export async function GET(request: Request) {
  const staff = await requireRole(request, 'admin');
  if (isAuthorizationFailure(staff)) return staff;

  const { rows: [menu] } = await query(
    `SELECT
      COALESCE((SELECT json_agg(mc ORDER BY mc.sort_order, mc.name)
        FROM menu_categories mc WHERE mc.restaurant_id = $1), '[]'::json) AS categories,
      COALESCE((SELECT json_agg(to_jsonb(mi) ||
        jsonb_build_object('service_course_id', sc.id, 'category', jsonb_build_object('name', mc.name)) ORDER BY mi.name)
        FROM menu_items mi
        JOIN menu_categories mc ON mc.id = mi.category_id AND mc.restaurant_id = mi.restaurant_id
        JOIN service_courses sc ON sc.restaurant_id = mi.restaurant_id
          AND sc.id = COALESCE(mi.service_course_id, mi.restaurant_id)
        WHERE mi.restaurant_id = $1), '[]'::json) AS items,
      COALESCE((SELECT json_agg(json_build_object(
        'id', sc.id, 'name', sc.name, 'sort_order', sc.sort_order, 'is_default', sc.id = sc.restaurant_id
      ) ORDER BY sc.sort_order)
        FROM service_courses sc WHERE sc.restaurant_id = $1), '[]'::json) AS service_courses`,
    [staff.restaurantId],
  );
  return NextResponse.json(menu);
}

export async function POST(request: Request) {
  const staff = await requireRole(request, 'admin');
  if (isAuthorizationFailure(staff)) return staff;

  const body = await request.json().catch(() => null);
  const price = Number(body?.price);
  const courseId = body?.service_course_id ?? null;
  if (typeof body?.name !== 'string' || !body.name.trim() || !isServiceId(body.category_id) ||
      !Number.isFinite(price) || price < 0 || (courseId !== null && !isServiceId(courseId))) {
    return NextResponse.json({ error: 'Datos de platillo inválidos' }, { status: 400 });
  }
  const { rows: [item] } = await query(
    `INSERT INTO menu_items (restaurant_id, name, description, price, category_id, image_url, modifiable_ingredients, service_course_id)
     SELECT $1, $2, $3, $4, mc.id, $5, $6, $8 FROM menu_categories mc
     WHERE mc.id = $7 AND mc.restaurant_id = $1
       AND EXISTS (SELECT 1 FROM service_courses WHERE restaurant_id = $1 AND id = COALESCE($8, $1))
     RETURNING *`,
    [staff.restaurantId, body.name.trim(), body.description || null, price, body.image_url || null,
      body.modifiable_ingredients || null, body.category_id, courseId],
  );
  if (!item) return NextResponse.json({ error: 'Categoría o tiempo de servicio no encontrado' }, { status: 404 });
  return NextResponse.json({ data: item }, { status: 201 });
}

export async function PATCH(request: Request) {
  const staff = await requireRole(request, 'admin');
  if (isAuthorizationFailure(staff)) return staff;

  const body = await request.json().catch(() => null);
  if (!isServiceId(body?.id) || !(body?.service_course_id === null || isServiceId(body?.service_course_id))) {
    return NextResponse.json({ error: 'Tiempo de servicio inválido' }, { status: 400 });
  }
  const { rows: [item] } = await query(
    `UPDATE menu_items SET service_course_id = $3
     WHERE restaurant_id = $1 AND id = $2
       AND EXISTS (SELECT 1 FROM service_courses WHERE restaurant_id = $1 AND id = COALESCE($3, $1))
     RETURNING id, COALESCE(service_course_id, restaurant_id) AS service_course_id`,
    [staff.restaurantId, body.id, body.service_course_id],
  );
  if (!item) return NextResponse.json({ error: 'Platillo o tiempo de servicio no encontrado' }, { status: 404 });
  return NextResponse.json({ data: item });
}

export async function DELETE(request: Request) {
  const staff = await requireRole(request, 'admin');
  if (isAuthorizationFailure(staff)) return staff;
  const id = new URL(request.url).searchParams.get('id');
  if (!isServiceId(id)) return NextResponse.json({ error: 'Falta el platillo' }, { status: 400 });
  const result = await query('DELETE FROM menu_items WHERE id = $1 AND restaurant_id = $2', [id, staff.restaurantId]);
  return result.rowCount
    ? NextResponse.json({ success: true })
    : NextResponse.json({ error: 'Platillo no encontrado' }, { status: 404 });
}
