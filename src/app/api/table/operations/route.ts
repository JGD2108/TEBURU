import { NextResponse } from 'next/server';
import { getPoolClient } from '@/lib/db';
import { isAuthorizationFailure, requireRole } from '@/lib/auth';
import { assignGroup, closeGroup, openTables, parseUuid, parseUuidList, regenerateCode } from '@/lib/table-operations';
import { TableOperationError, type TableOperationInput } from '@/lib/table-operations-types';

const messages: Record<TableOperationError['code'], string> = {
  INVALID_INPUT: 'Datos de operación inválidos.', TABLE_NOT_FOUND: 'Mesa no encontrada.', FORBIDDEN: 'No tienes permiso para operar esta mesa.', INVALID_WAITER: 'El mesero no pertenece al restaurante.', GROUP_CONFLICT: 'La operación debe incluir un grupo compatible.', TABLE_UNAVAILABLE: 'La mesa no está disponible.', RESERVATION_ACTIVE: 'La mesa está reservada en este horario.', PENDING_ITEMS: 'Hay platos pendientes de entrega.', FORCE_CLOSE_APPROVAL_REQUIRED: 'Aprueba cada plato pendiente e indica el motivo.', SESSION_NOT_FOUND: 'No hay una sesión activa.', RESERVATION_CONFLICT: 'La reserva se cruza con una existente.', RESERVATION_NOT_FOUND: 'Reserva no encontrada.', RESERVATION_STATE_INVALID: 'La reserva no permite esa transición.', ACCESS_RATE_LIMITED: 'Demasiados intentos. Inténtalo más tarde.',
};

function failure(error: unknown) {
  if (!(error instanceof TableOperationError)) return NextResponse.json({ error: 'No se pudo completar la operación.', code: 'INTERNAL_ERROR' }, { status: 500 });
  const status = error.code === 'FORBIDDEN' ? 403 : error.code === 'TABLE_NOT_FOUND' || error.code === 'SESSION_NOT_FOUND' ? 404 : error.code === 'INVALID_INPUT' ? 400 : 409;
  return NextResponse.json({ error: messages[error.code], code: error.code, pending_items: error.pendingItems }, { status });
}

type GroupOperationResult = { table_ids: string[] };

export async function runOncePerTableGroup<T extends GroupOperationResult>(tableIds: string[], operation: (tableId: string) => Promise<T>) {
  const remaining = new Set(tableIds);
  const results: T[] = [];
  while (remaining.size) {
    const tableId = remaining.values().next().value as string;
    const result = await operation(tableId);
    results.push(result);
    result.table_ids.forEach((id) => remaining.delete(id));
  }
  return results;
}

/** Shared staff endpoint. UI callers receive a stable success/data/error contract. */
export async function POST(request: Request) {
  const staff = await requireRole(request, 'admin', 'waiter');
  if (isAuthorizationFailure(staff)) return staff;
  let client;
  let action: unknown;
  try {
    const input = await request.json() as TableOperationInput;
    action = input.action;
    const tableIds = input.table_ids ? parseUuidList(input.table_ids) : [parseUuid(input.table_id)];
    client = await getPoolClient(); await client.query('BEGIN');
    let data: unknown;
    switch (input.action) {
      case 'assign': data = await runOncePerTableGroup(tableIds, (id) => assignGroup(client!, staff, id, input.waiter_id ?? staff.userId)); break;
      case 'unassign': data = await runOncePerTableGroup(tableIds, (id) => assignGroup(client!, staff, id, null)); break;
      case 'open': data = await openTables(client, staff, tableIds, 'staff'); break;
      case 'regenerate_code': data = await regenerateCode(client, staff, tableIds[0]); break;
      case 'close': data = await runOncePerTableGroup(tableIds, (id) => closeGroup(client!, staff, id, false)); break;
      case 'force_close': data = await runOncePerTableGroup(tableIds, (id) => closeGroup(client!, staff, id, true, input.reason, input.approved_order_item_ids)); break;
      default: throw new TableOperationError('INVALID_INPUT');
    }
    await client.query('COMMIT');
    return NextResponse.json({ success: true, data });
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => undefined);
    if (!(error instanceof TableOperationError)) console.error('Table operation failed', { action, restaurantId: staff.restaurantId, message: error instanceof Error ? error.message : String(error) });
    return failure(error);
  } finally { client?.release(); }
}
