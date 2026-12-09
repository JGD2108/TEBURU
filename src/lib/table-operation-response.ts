import { NextResponse } from 'next/server';
import { ServiceError } from '@/lib/deliveries';
import { TableOperationError } from '@/lib/table-operations-types';

const messages: Record<TableOperationError['code'], string> = {
  INVALID_INPUT: 'Datos de operación inválidos.', TABLE_NOT_FOUND: 'Mesa no encontrada.', FORBIDDEN: 'No tienes permiso para operar esta mesa.', INVALID_WAITER: 'El mesero no pertenece al restaurante.', GROUP_CONFLICT: 'La operación debe incluir un grupo compatible.', TABLE_UNAVAILABLE: 'La mesa no está disponible.', RESERVATION_ACTIVE: 'La mesa está reservada en este horario.', PENDING_ITEMS: 'Hay platos pendientes de entrega.', FORCE_CLOSE_APPROVAL_REQUIRED: 'El saldo de entrega cambió. Revisa y aprueba las cantidades vigentes.', SESSION_NOT_FOUND: 'Sesión no encontrada.', SESSION_CLOSED: 'La sesión ya fue cerrada.', RESERVATION_CONFLICT: 'La reserva se cruza con una existente.', RESERVATION_NOT_FOUND: 'Reserva no encontrada.', RESERVATION_STATE_INVALID: 'La reserva no permite esa transición.', ACCESS_RATE_LIMITED: 'Demasiados intentos. Inténtalo más tarde.',
};

export function tableOperationFailure(error: unknown) {
  if (error instanceof ServiceError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  if (!(error instanceof TableOperationError)) return NextResponse.json({ error: 'No se pudo completar la operación.', code: 'INTERNAL_ERROR' }, { status: 500 });
  const status = error.code === 'FORBIDDEN' ? 403 : error.code === 'TABLE_NOT_FOUND' || error.code === 'SESSION_NOT_FOUND' ? 404 : error.code === 'INVALID_INPUT' ? 400 : 409;
  return NextResponse.json({
    error: error.message === error.code ? messages[error.code] : error.message,
    code: error.code, closures: error.closures, pending_items: error.closures?.[0]?.pending_items,
  }, { status });
}
