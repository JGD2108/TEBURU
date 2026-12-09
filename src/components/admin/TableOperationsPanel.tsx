'use client';

import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle, BellRing, CalendarClock, CheckCircle2, ClipboardList, KeyRound,
  LoaderCircle, RefreshCw, ShieldAlert, UsersRound, X,
} from 'lucide-react';
import type { ClosureBalance, ClosureTarget } from '@/lib/table-operations-types';
import { readApiResponse, requireApiSuccess, staffFetch } from '@/lib/api-client';
import { ReservationSeatingDialog } from './ReservationSeatingDialog';

type View = 'live' | 'tables' | 'reservations';
const reservationActionMessage = {
  arrive: 'Llegada registrada.',
  confirm: 'Reserva confirmada.',
  reject: 'Reserva rechazada.',
  seat: 'Sesión abierta.',
  wait: 'Espera registrada.',
  withdraw: 'Retiro confirmado.',
};
type Operation = 'assign' | 'unassign' | 'open' | 'close' | 'reserve' | 'regenerate_code' | 'force_close';
type ClosureAction = Extract<Operation, 'close' | 'force_close'>;
type ClosureRequest = {
  action: ClosureAction;
  closure_targets: ClosureTarget[];
  operation_id: string;
  reason?: string;
};
type TableState = 'available' | 'occupied' | 'reserved' | string;

type OperationalTable = {
  id: string;
  table_number: number;
  capacity?: number | null;
  status: TableState;
  assigned_waiter_id?: string | null;
  assigned_waiter?: { name?: string | null } | null;
  assigned_waiter_name?: string | null;
  current_session_id?: string | null;
  session_access_code?: string | null;
  group_id?: string | null;
  group_table_numbers?: number[];
  pending_order_count?: number;
  pending_revision?: string | null;
  pending_items?: ClosureBalance['pending_items'];
  needs_attention?: boolean;
  reservation?: { id: string; customer_name: string; starts_at: string; ends_at: string; party_size: number; status: string; reservation_timezone?: string } | null;
};

type Waiter = { user_id: string; name: string };
type ReservationConflict = {
  kind: 'projected_session' | 'occupied_at_window' | 'earlier_wait';
  table_numbers: number[];
  source_reservation: { id: string; customer_name: string } | null;
  projected_until: string | null;
};
type Reservation = {
  id: string; customer_name: string; party_size: number; starts_at: string; ends_at: string; starts_at_local?: string;
  status: 'pending' | 'confirmed' | 'arrived' | 'cancelled' | 'completed' | 'no_show' | string;
  active_waiting_count?: number;
  reservation_timezone?: string | null;
  uses_default_duration?: boolean;
  scheduled_conflict?: boolean;
  reservation_conflicts?: ReservationConflict[];
  waiting_since?: string | null; waiting_conflict?: boolean; session_opened?: boolean; table_numbers?: number[]; notes?: string | null; customer_contact?: string | null; access_code?: string | null;
};
type AuditEvent = { source?: string; actual_arrival_at?: string | null; reservation_timezone?: string | null; pending_items?: ClosureBalance['pending_items'] | null; id: string; created_at: string; action: string; actor_name?: string | null; scope?: string | null; reason?: string | null };
type Notice = { id: string; message: string; created_at?: string; read?: boolean };

type OperationPayload = {
  tables?: OperationalTable[]; waiters?: Waiter[]; reservations?: Reservation[];
  audit_events?: AuditEvent[]; notifications?: Notice[];
};
type OperationResponse = OperationPayload & { data?: OperationPayload };
type LegacyOverviewPayload = { tables?: OperationalTable[]; waiters?: Waiter[]; error?: string };

const emptyReservation = { customer_name: '', customer_contact: '', party_size: '2', starts_at: '', duration_minutes: '', notes: '' };

function customDuration(reservation?: Reservation) {
  if (!reservation || reservation.uses_default_duration !== false) return '';
  return String((Date.parse(reservation.ends_at) - Date.parse(reservation.starts_at)) / 60_000);
}
const inputStyle = { width: '100%', border: '1px solid var(--border-color)', borderRadius: 10, padding: '10px 12px', background: 'var(--bg-base)', color: 'var(--text-main)' };
const dialogOverlay = { position: 'fixed', inset: 0, zIndex: 10, background: 'rgba(0,0,0,.66)', display: 'grid', placeItems: 'center', padding: 18 } as const;
const dialogPanel = { width: 'min(580px,100%)', padding: 24, maxHeight: '90vh', overflowY: 'auto' } as const;

function formatWhen(value?: string, timeZone?: string) {
  if (!value) return 'Sin horario';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat('es-CO', { dateStyle: 'medium', timeStyle: 'short', timeZone }).format(date);
}

function describeReservationConflict(conflict: ReservationConflict) {
  const name = conflict.source_reservation?.customer_name;
  const tables = `${conflict.table_numbers.length === 1 ? 'la mesa' : 'las mesas'} ${conflict.table_numbers.join(', ')}`;
  if (conflict.kind === 'earlier_wait') {
    return `${name ?? 'Un grupo anterior'} está en espera por ${tables}. Decide cómo atender ambas reservas.`;
  }
  const session = name ? `La sesión de ${name}` : 'Una sesión activa';
  if (conflict.kind === 'occupied_at_window') return `${session} sigue ocupando ${tables}.`;
  return `${session} podría cruzarse con esta reserva en ${tables}.`;
}

function tableStatus(table: OperationalTable) {
  if (table.reservation && table.status !== 'occupied') return 'Reservada';
  return table.status === 'occupied' ? 'Ocupada' : table.status === 'reserved' ? 'Reservada' : 'Disponible';
}

function errorMessage(error: unknown) { return error instanceof Error ? error.message : 'No se pudo completar la operación.'; }

export default function TableOperationsPanel({ reservationsOnly = false }: { reservationsOnly?: boolean }) {
  const [seating, setSeating] = useState<Reservation | null>(null);
  const [withdrawal, setWithdrawal] = useState<Reservation | null>(null);
  const [alternative, setAlternative] = useState<Reservation | null>(null);
  const [alternativeIds, setAlternativeIds] = useState<string[]>([]);
  const [arrivalCorrectionId, setArrivalCorrectionId] = useState<string | null>(null);
  const [reservationPending, setReservationPending] = useState(false);
  const [reservationSearch, setReservationSearch] = useState('');
  const [view, setView] = useState<View>(reservationsOnly ? 'reservations' : 'live');
  const [tables, setTables] = useState<OperationalTable[]>([]);
  const [waiters, setWaiters] = useState<Waiter[]>([]);
  const [reservations, setReservations] = useState<Reservation[]>([]);
  const [audits, setAudits] = useState<AuditEvent[]>([]);
  const [notices, setNotices] = useState<Notice[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [statusFilter, setStatusFilter] = useState('all');
  const [waiterFilter, setWaiterFilter] = useState('all');
  const [groupFilter, setGroupFilter] = useState('all');
  const [pendingOnly, setPendingOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [compatibilityMode, setCompatibilityMode] = useState(false);
  const [message, setMessage] = useState<{ tone: 'success' | 'error' | 'info'; text: string } | null>(null);
  const [working, setWorking] = useState<Operation | null>(null);
  const [confirmation, setConfirmation] = useState<Operation | null>(null);
  const [waiterId, setWaiterId] = useState('');
  const [forceReason, setForceReason] = useState('');
  const [closureBalances, setClosureBalances] = useState<ClosureBalance[]>([]);
  const [closureFeedback, setClosureFeedback] = useState<string | null>(null);
  const [closureRetry, setClosureRetry] = useState<ClosureRequest | null>(null);
  const [reservationForm, setReservationForm] = useState(emptyReservation);
  const [editingReservationId, setEditingReservationId] = useState<string | null>(null);
  const [reservationCodes, setReservationCodes] = useState<Record<string, string>>({});
  const [revealedSessionCode, setRevealedSessionCode] = useState<{ tableNumbers: number[]; code: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await staffFetch('/api/admin/table-operations');
      if (response.ok) {
        const body = await readApiResponse<OperationResponse>(response);
        const payload = body.data ?? body;
        setTables(payload.tables ?? []); setWaiters(payload.waiters ?? []); setReservations(payload.reservations ?? []);
        setAudits(payload.audit_events ?? []); setNotices(payload.notifications ?? []); setCompatibilityMode(false);
      } else if (response.status === 404) {
        const legacy = await staffFetch('/api/admin/overview');
        const payload = requireApiSuccess(legacy, await readApiResponse<LegacyOverviewPayload>(legacy), 'No se pudo cargar la operación de mesas.');
        setTables(payload.tables ?? []); setWaiters(payload.waiters ?? []); setReservations([]); setAudits([]); setNotices([]); setCompatibilityMode(true);
      } else throw new Error((await readApiResponse<{ error?: string }>(response)).error ?? 'No se pudo cargar la operación de mesas.');
    } catch (error) { setMessage({ tone: 'error', text: errorMessage(error) }); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); const timer = window.setInterval(() => void load(), 20_000); return () => window.clearInterval(timer); }, [load]);

  const groups = useMemo(() => Array.from(new Set(tables.map((table) => table.group_id).filter(Boolean))) as string[], [tables]);
  const filteredTables = useMemo(() => tables.filter((table) => {
    const label = tableStatus(table).toLowerCase();
    const assigned = table.assigned_waiter_id ?? 'unassigned';
    return (statusFilter === 'all' || label === statusFilter) && (waiterFilter === 'all' || assigned === waiterFilter)
      && (groupFilter === 'all' || table.group_id === groupFilter) && (!pendingOnly || (table.pending_order_count ?? 0) > 0);
  }), [tables, statusFilter, waiterFilter, groupFilter, pendingOnly]);
  const selectedTables = tables.filter((table) => selected.includes(table.id));
  const alternativeTables = tables.filter((table) => table.status === 'available' && !table.current_session_id && (table.capacity ?? 0) > 0);
  const alternativeCapacity = alternativeTables.filter((table) => alternativeIds.includes(table.id)).reduce((sum, table) => sum + (table.capacity ?? 0), 0);
  const hasPartialGroup = selectedTables.some((table) => {
    if (!table.group_id) return false;
    const groupIds = tables.filter((candidate) => candidate.group_id === table.group_id).map((candidate) => candidate.id);
    return groupIds.some((id) => !selected.includes(id));
  });

  const toggle = (id: string) => setSelected((current) => {
    const table = tables.find((candidate) => candidate.id === id);
    const groupIds = table?.group_id ? tables.filter((candidate) => candidate.group_id === table.group_id).map((candidate) => candidate.id) : [id];
    return groupIds.every((groupId) => current.includes(groupId))
      ? current.filter((value) => !groupIds.includes(value))
      : Array.from(new Set([...current, ...groupIds]));
  });
  const clearSelection = () => setSelected([]);

  const reviewClosure = (action: ClosureAction, selection: OperationalTable[]) => {
    const balances = new Map<string, ClosureBalance>();
    for (const table of selection) {
      const sessionId = table.current_session_id;
      if (!sessionId || table.pending_revision == null) {
        setMessage({ tone: 'error', text: 'Selecciona mesas con una sesión abierta.' });
        return;
      }
      balances.set(sessionId, {
        session_id: sessionId,
        table_ids: tables.filter((candidate) => candidate.current_session_id === sessionId).map((candidate) => candidate.id),
        table_numbers: table.group_table_numbers?.length ? table.group_table_numbers : [table.table_number],
        pending_revision: table.pending_revision,
        pending_items: table.pending_items ?? [],
      });
    }
    setClosureBalances([...balances.values()]);
    setClosureFeedback(null);
    setForceReason('');
    setConfirmation(action);
  };

  const sendClosure = async (action: ClosureAction) => {
    if (working || !closureBalances.length) return;
    if (!closureRetry && action === 'force_close' && !forceReason.trim()) {
      setClosureFeedback('Indica el motivo del cierre forzado.');
      return;
    }
    const attempt = closureRetry ?? {
      action,
      closure_targets: closureBalances.map(({ session_id, table_ids, pending_revision }) => ({
        session_id, table_ids, pending_revision,
      })),
      operation_id: crypto.randomUUID(),
      reason: action === 'force_close' ? forceReason : undefined,
    };
    setWorking(action);
    setClosureFeedback(null);
    try {
      const response = await staffFetch('/api/admin/table-operations/actions', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(attempt),
      });
      const payload = await readApiResponse<{ success?: boolean; error?: string; closures?: ClosureBalance[] }>(response);
      if (response.status >= 500) throw new Error(payload.error);
      setClosureRetry(null);
      if (!response.ok) {
        if (payload.closures?.length) {
          const latest = new Map(payload.closures.map((balance) => [balance.session_id, balance]));
          setClosureBalances((current) => current.map((balance) => latest.get(balance.session_id) ?? balance));
        }
        setClosureFeedback(payload.error ?? 'No se pudo cerrar la sesión.');
        return;
      }
      setMessage({ tone: 'success', text: 'Se confirmó el cierre de las sesiones seleccionadas.' });
      clearSelection();
      setConfirmation(null);
      await load();
    } catch {
      setClosureRetry(attempt);
      setClosureFeedback('No se pudo confirmar el cierre. Reintenta para recuperar su recibo.');
    } finally {
      setWorking(null);
    }
  };

  const sendOperation = async (operation: Operation) => {
    if (!selected.length) return setMessage({ tone: 'error', text: 'Selecciona al menos una mesa.' });
    if (hasPartialGroup) return setMessage({ tone: 'error', text: 'Completa cada grupo de mesas antes de confirmar la operación.' });
    if (operation === 'assign' && !waiterId) return setMessage({ tone: 'error', text: 'Selecciona el mesero responsable.' });
    setWorking(operation);
    try {
      if (compatibilityMode && operation === 'assign' && selected.length === 1) {
        const response = await staffFetch('/api/admin/overview', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ table_id: selected[0], assigned_waiter_id: waiterId }) });
        requireApiSuccess(response, await readApiResponse<{ success?: boolean; error?: string }>(response), 'No se pudo asignar el mesero.');
      } else if (compatibilityMode && operation === 'open') {
        const response = await staffFetch('/api/table/activate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ table_ids: selected }) });
        requireApiSuccess(response, await readApiResponse<{ pin?: string; error?: string }>(response), 'No se pudieron abrir las mesas.');
      } else {
        if (compatibilityMode) throw new Error('Esta acción estará disponible cuando se despliegue el servicio de operación de mesas.');
        const response = await staffFetch('/api/admin/table-operations/actions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: operation, table_ids: selected, waiter_id: waiterId || undefined }) });
        const payload = requireApiSuccess(response, await readApiResponse<{ data?: { session_access_code?: string | null }; error?: string }>(response), 'La operación fue rechazada.');
        if ((operation === 'open' || operation === 'regenerate_code') && payload.data?.session_access_code) setRevealedSessionCode({ tableNumbers: selectedTables.map((table) => table.table_number), code: payload.data.session_access_code });
      }
      setMessage({ tone: 'success', text: 'Operación confirmada para el grupo seleccionado.' }); clearSelection(); setConfirmation(null); await load();
    } catch (error) { setMessage({ tone: 'error', text: errorMessage(error) }); }
    finally { setWorking(null); }
  };

  const submitArrivalCorrection = async (event: FormEvent<HTMLFormElement>, reservation: Reservation) => {
    event.preventDefault();
    if (reservationPending) return;
    const actualArrivalAt = new FormData(event.currentTarget).get('actual_arrival_at');
    setMessage(null);
    setReservationPending(true);
    try {
      const response = await staffFetch('/api/admin/reservations', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: reservation.id, action: 'correct_arrival', actual_arrival_at: actualArrivalAt }),
      });
      const { data } = requireApiSuccess(response, await readApiResponse<{
        data?: { status: string; waiting_since: string | null }; error?: string;
      }>(response), 'No se pudo corregir la llegada.');
      setArrivalCorrectionId(null);
      const text = data?.status === 'no_show'
        ? 'Llegada tardía registrada.'
        : data?.waiting_since ? 'Llegada corregida. El grupo está en espera.' : 'Llegada corregida.';
      setMessage({ tone: 'success', text });
      await load();
    } catch (error) { setMessage({ tone: 'error', text: errorMessage(error) }); }
    finally { setReservationPending(false); }
  };

  const reservationAction = async (reservation: Reservation, action: keyof typeof reservationActionMessage, tableIds?: string[], acceptWaitingConflict = false) => {
    if (reservationPending) return;
    setMessage(null);
    setReservationPending(true);
    try {
      const response = await staffFetch('/api/admin/reservations', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: reservation.id, action, table_ids: tableIds, accept_waiting_conflict: acceptWaitingConflict }) });
      const payload = requireApiSuccess(response, await readApiResponse<{ data?: { session_access_code?: string; table_numbers?: number[] }; error?: string }>(response), 'No se pudo completar la acción.');
      if (payload.data?.session_access_code) setRevealedSessionCode({ tableNumbers: payload.data.table_numbers ?? reservation.table_numbers ?? [], code: payload.data.session_access_code });
      if (action === 'withdraw') setWithdrawal(null);
      if (action === 'seat') setAlternative(null);
      setMessage({ tone: 'success', text: reservationActionMessage[action] });
      await load();
    } catch (error) { setMessage({ tone: 'error', text: errorMessage(error) }); }
    finally { setReservationPending(false); }
  };

  const submitReservation = async (event: FormEvent) => {
    event.preventDefault();
    if (!selected.length) return setMessage({ tone: 'error', text: 'Selecciona las mesas que reservarás.' });
    if (hasPartialGroup) return setMessage({ tone: 'error', text: 'Completa cada grupo de mesas antes de crear la reserva.' });
    setWorking('reserve');
    try {
      if (compatibilityMode) throw new Error('El módulo de reservas aún no está disponible en este restaurante.');
      const previous = reservations.find(reservation => reservation.id === editingReservationId);
      const requestedDuration = reservationForm.duration_minutes;
      const durationMinutes = previous && requestedDuration === customDuration(previous)
        ? undefined
        : requestedDuration === '' ? null : Number(requestedDuration);
      const response = await staffFetch('/api/admin/reservations', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...reservationForm, id: editingReservationId ?? undefined, party_size: Number(reservationForm.party_size), duration_minutes: durationMinutes, table_ids: selected }),
      });
      const payload = requireApiSuccess(response, await readApiResponse<{ data?: { id?: string; access_code?: string | null }; error?: string }>(response), 'No se pudo guardar la reserva.');
      if (payload.data?.id && payload.data.access_code) setReservationCodes((current) => ({ ...current, [payload.data!.id!]: payload.data!.access_code! }));
      setMessage({ tone: 'success', text: editingReservationId ? 'Reserva actualizada.' : 'Reserva creada. Comparte el código exclusivo con el cliente.' }); setReservationForm(emptyReservation); setEditingReservationId(null); clearSelection(); setConfirmation(null); await load();
    } catch (error) { setMessage({ tone: 'error', text: errorMessage(error) }); }
    finally { setWorking(null); }
  };

  const startReservation = (reservation?: Reservation) => {
    if (reservation) {
      setEditingReservationId(reservation.id);
      setReservationForm({ customer_name: reservation.customer_name, customer_contact: reservation.customer_contact ?? '', party_size: String(reservation.party_size), starts_at: reservation.starts_at_local ?? reservation.starts_at.slice(0, 16), duration_minutes: customDuration(reservation), notes: reservation.notes ?? '' });
      const ids = tables.filter((table) => reservation.table_numbers?.includes(table.table_number)).map((table) => table.id);
      setSelected(ids);
    } else {
      setEditingReservationId(null); setReservationForm(emptyReservation); clearSelection();
    }
    setConfirmation('reserve');
  };

  const cancelReservation = async (reservation: Reservation) => {
    if (!window.confirm(`¿Cancelar la reserva de ${reservation.customer_name}? Las mesas volverán a estar disponibles para ese horario.`)) return;
    setWorking('reserve');
    try {
      const response = await staffFetch('/api/admin/reservations', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: reservation.id }) });
      requireApiSuccess(response, await readApiResponse<{ error?: string }>(response), 'No se pudo cancelar la reserva.');
      setMessage({ tone: 'success', text: 'Reserva cancelada.' }); await load();
    } catch (error) { setMessage({ tone: 'error', text: errorMessage(error) }); }
    finally { setWorking(null); }
  };

  const actionLabel: Record<Operation, string> = { assign: 'Asignar mesero', unassign: 'Quitar responsable', open: 'Abrir mesas', close: 'Cerrar mesas', reserve: 'Crear reserva', regenerate_code: 'Regenerar código', force_close: 'Cierre forzado' };

  return <section className="animate-fade-up" aria-labelledby="table-operations-title">
    {seating && <ReservationSeatingDialog reservation={seating} overlayStyle={dialogOverlay} panelStyle={dialogPanel}
      onClose={() => setSeating(null)}
      onSaved={async (text, data) => {
        if (data.session_access_code) setRevealedSessionCode({ tableNumbers: data.table_numbers ?? seating.table_numbers ?? [], code: data.session_access_code });
        setMessage({ tone: 'success', text });
        await load();
      }} />}
    {withdrawal && <div role="dialog" aria-modal="true" aria-label="Confirmar retiro" style={dialogOverlay}>
      <div className="glass-panel" style={dialogPanel}>
        <p>¿Confirmas que el grupo se retiró? La reserva finalizará y la mesa dejará de estar protegida para este grupo</p>
        {message?.tone === 'error' && <p role="alert">{message.text}</p>}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <button className="btn-secondary" disabled={reservationPending} onClick={() => setWithdrawal(null)}>Volver</button>
          <button className="btn-primary" disabled={reservationPending} onClick={() => void reservationAction(withdrawal, 'withdraw')}>Confirmar retiro</button>
        </div>
      </div>
    </div>}
    {alternative && <div role="dialog" aria-modal="true" aria-label="Mesas alternativas" style={dialogOverlay}>
      <div className="glass-panel" style={dialogPanel}>
        <h2 style={{ marginTop: 0 }}>Mesas alternativas</h2>
        <p>El grupo decide si acepta las mesas alternativas o continúa esperando.</p>
        <fieldset disabled={reservationPending} style={{ border: 0, padding: 0, display: 'grid', gap: 8, marginBottom: 16 }}>
          <legend>Capacidad seleccionada: {alternativeCapacity} de {alternative.party_size} personas</legend>
          {alternativeTables.map(table => <label key={table.id}>
            <input type="checkbox" checked={alternativeIds.includes(table.id)} onChange={() => setAlternativeIds(ids => ids.includes(table.id) ? ids.filter(id => id !== table.id) : [...ids, table.id])}/>
            {' '}Mesa {table.table_number} · {table.capacity} personas
          </label>)}
          {!alternativeTables.length && <p>No hay mesas disponibles para ofrecer.</p>}
        </fieldset>
        {message?.tone === 'error' && <p role="alert">{message.text}</p>}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <button className="btn-secondary" disabled={reservationPending} onClick={() => setAlternative(null)}>Seguir esperando</button>
          <button className="btn-primary" disabled={reservationPending || alternativeCapacity < alternative.party_size} onClick={() => void reservationAction(alternative, 'seat', alternativeIds)}>El grupo acepta y abre sesión</button>
        </div>
      </div>
    </div>}
    <header style={{ display: 'flex', justifyContent: 'space-between', gap: 20, alignItems: 'end', flexWrap: 'wrap', marginBottom: 24 }}>
      <div><p className="eyebrow">Operación de sala</p><h1 id="table-operations-title" style={{ margin: 0, fontSize: 'clamp(2rem, 4vw, 3.2rem)' }}>Mesas, reservas y turnos</h1><p style={{ color: 'var(--text-muted)', maxWidth: 680 }}>Trabaja por grupo: cada acción se valida antes de confirmar y nunca deja una asignación o sesión a medias.</p></div>
      <button className="btn-secondary" onClick={() => void load()} disabled={loading}><RefreshCw size={17} className={loading ? 'spin' : ''}/> Actualizar</button>
    </header>
    {compatibilityMode && <div role="status" style={{ padding: '12px 14px', background: 'rgba(255,165,2,.13)', border: '1px solid rgba(255,165,2,.35)', borderRadius: 12, marginBottom: 18, color: '#ffd278' }}>Vista de compatibilidad: puedes asignar, abrir o cerrar una mesa con los contratos actuales. Reservas, auditoría y acciones por grupo aparecerán al habilitar el servicio operativo.</div>}
    {message && <div role="status" style={{ padding: '12px 14px', borderRadius: 12, marginBottom: 18, background: message.tone === 'error' ? 'rgba(255,71,87,.13)' : message.tone === 'success' ? 'rgba(46,213,115,.13)' : 'rgba(255,165,2,.13)', color: message.tone === 'error' ? '#ff9ca5' : message.tone === 'success' ? '#8ff2b2' : '#ffd278' }}>{message.text}</div>}
    {!reservationsOnly && <nav aria-label="Vistas de operaciones" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 18 }}>{([['live', 'Operación en vivo'], ['tables', 'Gestión de mesas'], ['reservations', 'Reservas e historial']] as [View, string][]).map(([id, label]) => <button key={id} className={view === id ? 'btn-primary' : 'btn-secondary'} onClick={() => setView(id)}>{label}</button>)}</nav>}
    {view !== 'reservations' && <>
      <div className="glass-panel" style={{ padding: 16, display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(160px,1fr))', gap: 10, marginBottom: 16 }}>
        <select aria-label="Filtrar por estado" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} style={inputStyle}><option value="all">Todos los estados</option><option value="disponible">Disponibles</option><option value="ocupada">Ocupadas</option><option value="reservada">Reservadas</option></select>
        <select aria-label="Filtrar por mesero" value={waiterFilter} onChange={(event) => setWaiterFilter(event.target.value)} style={inputStyle}><option value="all">Todos los meseros</option><option value="unassigned">Sin responsable</option>{waiters.map((waiter) => <option key={waiter.user_id} value={waiter.user_id}>{waiter.name}</option>)}</select>
        <select aria-label="Filtrar por grupo" value={groupFilter} onChange={(event) => setGroupFilter(event.target.value)} style={inputStyle}><option value="all">Todos los grupos</option>{groups.map((group) => <option key={group} value={group}>Grupo {group.slice(0, 8)}</option>)}</select>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--text-muted)', paddingInline: 6 }}><input type="checkbox" checked={pendingOnly} onChange={(event) => setPendingOnly(event.target.checked)}/> Solo pedidos pendientes</label>
      </div>
      <div aria-label="Resumen de operación" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr))', gap: 12, marginBottom: 16 }}>{[['Disponibles', tables.filter((table) => tableStatus(table) === 'Disponible').length, 'var(--sage)'], ['Ocupadas', tables.filter((table) => tableStatus(table) === 'Ocupada').length, 'var(--brand)'], ['Reservadas', tables.filter((table) => tableStatus(table) === 'Reservada').length, 'var(--sun)'], ['Sin mesero', tables.filter((table) => !table.assigned_waiter_id).length, '#8b9bb4']].map(([label, value, color]) => <div className="glass-panel" key={String(label)} style={{ padding: '15px 17px', borderLeft: `3px solid ${color}` }}><span style={{ display: 'block', color: 'var(--text-muted)', fontSize: '.82rem' }}>{label}</span><strong style={{ fontSize: '1.6rem' }}>{value}</strong></div>)}</div>
      {selected.length > 0 && <div className="glass-panel" style={{ position: 'sticky', top: 12, zIndex: 2, padding: 14, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 16, borderColor: hasPartialGroup ? 'var(--sun)' : 'var(--primary)' }}><strong>{selected.length} mesas seleccionadas</strong>{hasPartialGroup && <span style={{ color: '#ffd278' }}><AlertTriangle size={16}/> Grupo incompleto</span>}<select aria-label="Mesero para asignar" value={waiterId} onChange={(event) => setWaiterId(event.target.value)} style={{ ...inputStyle, width: 'auto' }}><option value="">Elegir mesero…</option>{waiters.map((waiter) => <option key={waiter.user_id} value={waiter.user_id}>{waiter.name}</option>)}</select>{(['assign','unassign','open','close','reserve'] as Operation[]).map((operation) => <button key={operation} className={operation === 'close' ? 'btn-secondary' : 'btn-primary'} onClick={() => operation === 'close' ? reviewClosure(operation, selectedTables) : setConfirmation(operation)} disabled={hasPartialGroup || (operation === 'close' && compatibilityMode)}>{actionLabel[operation]}</button>)}<button className="btn-secondary" onClick={clearSelection}>Limpiar</button></div>}
      {loading && !tables.length ? <p style={{ color: 'var(--text-muted)' }}>Cargando la proyección del salón…</p> : <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(285px,1fr))', gap: 14 }}>{filteredTables.map((table) => { const checked = selected.includes(table.id); const status = tableStatus(table); const responsible = table.assigned_waiter?.name ?? table.assigned_waiter_name ?? 'Sin responsable'; return <article key={table.id} className="glass-panel" style={{ padding: 18, borderColor: checked ? 'var(--primary)' : table.needs_attention ? 'var(--sun)' : 'var(--border-color)' }}><div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}><label style={{ display: 'flex', gap: 12, cursor: 'pointer' }}><input type="checkbox" checked={checked} onChange={() => toggle(table.id)} aria-label={`Seleccionar mesa ${table.table_number}`}/><span><strong style={{ fontSize: '1.25rem' }}>Mesa {table.table_number}</strong><small style={{ display: 'block', color: status === 'Ocupada' ? '#ff9ca5' : status === 'Reservada' ? '#ffd278' : '#8ff2b2' }}>{status}</small></span></label>{table.needs_attention && <span title="Solicita atención" style={{ color: '#ffd278' }}><BellRing size={19}/></span>}</div><div style={{ display: 'grid', gap: 7, paddingTop: 14, color: 'var(--text-muted)', fontSize: '.88rem' }}><span><UsersRound size={15}/> {responsible}</span><span><ClipboardList size={15}/> {table.pending_order_count ?? 0} platos pendientes</span>{table.group_table_numbers && table.group_table_numbers.length > 1 && <span>Grupo: {table.group_table_numbers.map((number) => `M${number}`).join(' · ')}</span>}{table.current_session_id && <span>Sesión {table.current_session_id.slice(0, 8)}</span>}{table.current_session_id && <span><KeyRound size={15}/> Código de sesión: <strong>{table.session_access_code ?? '—'}</strong></span>}{table.reservation && <span style={{ color: '#ffd278' }}><CalendarClock size={15}/> {table.reservation.customer_name} · {formatWhen(table.reservation.starts_at, table.reservation.reservation_timezone)}</span>}</div><div style={{ display: 'flex', gap: 8, marginTop: 16 }}><button className="btn-secondary" disabled={!table.current_session_id} onClick={() => { setSelected([table.id]); setConfirmation('regenerate_code'); }}>Regenerar código de sesión</button>{table.status === 'occupied' && <button className="btn-secondary" disabled={compatibilityMode} onClick={() => reviewClosure('force_close', [table])}><ShieldAlert size={16}/> Forzar cierre</button>}</div></article>; })}</div>}
      {!loading && !filteredTables.length && <div className="glass-panel" style={{ padding: 28, color: 'var(--text-muted)' }}>No hay mesas que coincidan con estos filtros.</div>}
    </>}
    {view === 'reservations' && <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1.35fr) minmax(290px,.65fr)', gap: 16, alignItems: 'start' }}><section className="glass-panel" style={{ padding: 20 }}><div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center' }}><div><h2 style={{ margin: 0 }}>Agenda y reservas</h2><p style={{ color: 'var(--text-muted)' }}>Crea, ajusta o cancela reservas desde esta agenda. Las mesas se eligen dentro del formulario.</p></div><button className="btn-primary" onClick={() => startReservation()} disabled={compatibilityMode || tables.length === 0}><CalendarClock size={17}/> Nueva reserva</button></div><input aria-label="Buscar reserva por código, nombre o teléfono" placeholder="Buscar por código, nombre o teléfono" value={reservationSearch} onChange={e => setReservationSearch(e.target.value)} style={inputStyle}/><div style={{ display: 'grid', gap: 10, marginTop: 16 }}>{reservations.length ? reservations.filter(r => [r.customer_name, r.customer_contact, r.access_code].some(v => v?.toLowerCase().includes(reservationSearch.toLowerCase()))).map((reservation) => <article key={reservation.id} style={{ padding: 14, background: 'var(--bg-base)', borderRadius: 12, borderLeft: `3px solid ${reservation.status === 'no_show' || reservation.status === 'cancelled' ? 'var(--border-color)' : 'var(--sun)'}` }}><div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}><strong>{reservation.customer_name} · {reservation.party_size} personas</strong><span style={{ color: reservation.status === 'arrived' ? '#8ff2b2' : '#ffd278' }}>{reservation.session_opened && reservation.status === 'arrived' ? 'Sesión abierta' : reservation.status === 'no_show' ? 'No presentada' : reservation.status.replace('_', ' ')}</span></div><p style={{ margin: '7px 0', color: 'var(--text-muted)' }}>{formatWhen(reservation.starts_at, reservation.reservation_timezone ?? 'America/Bogota')} — {formatWhen(reservation.ends_at, reservation.reservation_timezone ?? 'America/Bogota')}</p>
    {reservation.scheduled_conflict && <p role="alert">Cruce de horarios con otra reserva en estas mesas.</p>}
    {!!reservation.reservation_conflicts?.length && <div role="alert" style={{ color: '#ffd278', marginBlock: 8 }}>
      {reservation.reservation_conflicts.map((conflict, index) => (
        <p key={index} style={{ margin: '4px 0' }}>
          {describeReservationConflict(conflict)}
          {conflict.projected_until && <> Fin estimado {formatWhen(conflict.projected_until, reservation.reservation_timezone ?? 'America/Bogota')}.</>}
        </p>
      ))}
    </div>}
    {reservation.waiting_conflict && reservation.status === 'arrived' && !reservation.session_opened &&
      <button className="btn-secondary" onClick={() => {
        if (window.confirm('Hay un grupo esperando estas mesas. ¿Confirmas atender esta reserva?')) {
          void reservationAction(reservation, 'seat', undefined, true);
        }
      }}>Atender esta reserva pese al conflicto</button>}
    <small style={{ color: 'var(--text-muted)' }}>Mesas: {reservation.table_numbers?.join(', ') ?? '—'}{reservation.notes ? ` · ${reservation.notes}` : ''}</small>{reservationCodes[reservation.id] && <p style={{ margin: '10px 0 0', color: '#8ff2b2' }}><KeyRound size={15}/> Código exclusivo: <strong style={{ letterSpacing: 2 }}>{reservationCodes[reservation.id]}</strong></p>}{reservation.status === 'pending' && <><button className="btn-secondary" onClick={() => void reservationAction(reservation, 'confirm')}>Confirmar reserva</button><button className="btn-secondary" onClick={() => void reservationAction(reservation, 'reject')}>Rechazar reserva</button></>}{['pending', 'confirmed'].includes(reservation.status) && <button className="btn-secondary" onClick={() => void reservationAction(reservation, 'arrive')}>Registrar llegada</button>}
    {['pending', 'confirmed', 'no_show'].includes(reservation.status) && (arrivalCorrectionId === reservation.id
      ? <form onSubmit={event => void submitArrivalCorrection(event, reservation)} style={{ display: 'grid', gap: 8, marginTop: 12 }}>
          <label>Hora real de llegada ({reservation.reservation_timezone ?? 'America/Bogota'})
            <input name="actual_arrival_at" type="datetime-local" step="1" required style={inputStyle}/>
          </label>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn-secondary" type="submit" disabled={reservationPending}>Guardar llegada</button>
            <button className="btn-secondary" type="button" onClick={() => setArrivalCorrectionId(null)} disabled={reservationPending}>Volver</button>
          </div>
        </form>
      : <button className="btn-secondary" onClick={() => setArrivalCorrectionId(reservation.id)} disabled={reservationPending}>Corregir llegada</button>)}
    {reservation.status === 'no_show' && <p style={{ color: 'var(--text-muted)' }}>Para una nueva atención, abre una mesa disponible en Sal?n y Mesas.</p>}
    {reservation.status === 'arrived' && <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
      <button className="btn-secondary" onClick={() => setSeating(reservation)}>Ajustar cantidad y mesas</button>
      {(reservation.active_waiting_count ?? 0) > 0 && <strong>{reservation.active_waiting_count} {reservation.active_waiting_count === 1 ? 'persona espera mesa' : 'personas esperan mesa'}</strong>}
    </div>}
    {reservation.status === 'arrived' && !reservation.session_opened && <div><button className="btn-secondary" onClick={() => void reservationAction(reservation, 'seat')}>Confirmar mesas y abrir sesión</button>{!reservation.waiting_since && <button className="btn-secondary" onClick={() => void reservationAction(reservation, 'wait')}>Registrar espera</button>}{reservation.waiting_since && <><strong>En espera</strong><button className="btn-secondary" onClick={() => { setAlternativeIds([]); setAlternative(reservation); }}>Ofrecer mesas alternativas</button><button className="btn-secondary" onClick={() => setWithdrawal(reservation)}>Registrar retiro</button></>}</div>}{!reservation.waiting_since && !reservation.session_opened && ['pending', 'confirmed', 'arrived'].includes(reservation.status) && <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 }}><button className="btn-secondary" onClick={() => startReservation(reservation)}>Editar o reprogramar</button>{!reservationsOnly && reservation.status !== 'arrived' && <button className="btn-secondary" onClick={() => void cancelReservation(reservation)} disabled={working !== null}>Cancelar</button>}</div>}</article>) : <p style={{ color: 'var(--text-muted)' }}>No hay reservas en el intervalo consultado.</p>}</div></section><aside className="glass-panel" style={{ padding: 20 }}><h2 style={{ marginTop: 0 }}>Historial operativo</h2><div style={{ display: 'grid', gap: 12 }}>{audits.length ? audits.map((event) => <div key={event.id} style={{ borderLeft: '2px solid var(--primary)', paddingLeft: 10 }}><strong style={{ textTransform: 'capitalize' }}>{event.source === 'arrival_correction' ? 'Corrección de llegada' : event.source === 'automatic_expiry' ? 'Vencimiento de reserva' : event.action.replaceAll('_', ' ')}</strong><small style={{ display: 'block', color: 'var(--text-muted)' }}>{event.actor_name ?? 'Sistema'} · {formatWhen(event.created_at)}</small>{event.actual_arrival_at && <small style={{ display: 'block' }}>Llegada real · {formatWhen(event.actual_arrival_at, event.reservation_timezone ?? 'America/Bogota')}</small>}{event.scope && <small style={{ color: 'var(--text-muted)' }}>{event.scope}</small>}{event.reason && <p>{event.reason}</p>}
      {!!event.pending_items?.length && <ul>{event.pending_items.map((item) => (
        <li key={item.order_item_id}>{item.item_name} × {item.pending_quantity}</li>
      ))}</ul>}</div>) : <p style={{ color: 'var(--text-muted)' }}>El historial aparecerá con el servicio operativo.</p>}</div></aside></div>}
    {notices.filter((notice) => !notice.read).length > 0 && <div className="glass-panel" style={{ padding: 14, marginTop: 16 }}><strong>Notificaciones internas</strong>{notices.filter((notice) => !notice.read).map((notice) => <p key={notice.id} style={{ marginBottom: 0, color: 'var(--text-muted)' }}>{notice.message}</p>)}</div>}
    {revealedSessionCode && <div className="glass-panel" role="status" style={{ padding: 14, marginTop: 16, borderColor: 'var(--primary)' }}><strong>Código de sesión autorizado · Mesa{revealedSessionCode.tableNumbers.length === 1 ? '' : 's'} {revealedSessionCode.tableNumbers.join(', ')}</strong><p style={{ margin: '8px 0 0', color: 'var(--text-muted)' }}>Compártelo solo con los comensales de esta sesión. No sustituye el código exclusivo de una reserva.</p><p style={{ margin: '8px 0 0', fontSize: '1.35rem', fontWeight: 700, letterSpacing: 3 }}>{revealedSessionCode.code}</p><button className="btn-secondary" style={{ marginTop: 10 }} onClick={() => setRevealedSessionCode(null)}>Ocultar código</button></div>}
    {confirmation && <div role="dialog" aria-modal="true" aria-labelledby="operation-confirmation" style={{ position: 'fixed', inset: 0, zIndex: 10, background: 'rgba(0,0,0,.66)', display: 'grid', placeItems: 'center', padding: 18 }}><div className="glass-panel" style={{ width: 'min(580px,100%)', padding: 24, maxHeight: '90vh', overflowY: 'auto' }}><div style={{ display: 'flex', justifyContent: 'space-between', gap: 16 }}><div><p className="eyebrow">Confirmación requerida</p><h2 id="operation-confirmation" style={{ marginTop: 0 }}>{confirmation === 'reserve' && editingReservationId ? 'Editar reserva' : actionLabel[confirmation]}</h2></div><button aria-label="Cerrar confirmación" className="btn-secondary" disabled={working !== null || closureRetry !== null} onClick={() => { setConfirmation(null); setEditingReservationId(null); }}><X size={17}/></button></div>{confirmation !== 'close' && confirmation !== 'force_close' && <p style={{ color: 'var(--text-muted)' }}>{confirmation === 'reserve' ? 'Selecciona las mesas y completa los datos. El servidor comprobará cruces de horario y grupos antes de guardar.' : `Se aplicará al grupo completo de ${selectedTables.map((table) => `Mesa ${table.table_number}`).join(', ')}. El servidor validará estado, reserva y compatibilidad antes del commit.`}</p>}{confirmation === 'reserve' ? <form onSubmit={submitReservation} style={{ display: 'grid', gap: 12 }}><fieldset style={{ border: 0, padding: 0, margin: 0 }}><legend style={{ marginBottom: 8 }}>Mesas reservadas</legend><div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>{tables.map((table) => <label key={table.id} style={{ display: 'flex', gap: 6, alignItems: 'center', padding: '7px 9px', background: selected.includes(table.id) ? 'rgba(255,71,87,.13)' : 'var(--bg-base)', border: '1px solid var(--border-color)', borderRadius: 8 }}><input type="checkbox" checked={selected.includes(table.id)} onChange={() => toggle(table.id)}/> Mesa {table.table_number}</label>)}</div></fieldset><label>Cliente<input required value={reservationForm.customer_name} onChange={(event) => setReservationForm({ ...reservationForm, customer_name: event.target.value })} style={inputStyle}/></label><label>Teléfono<input required type="tel" value={reservationForm.customer_contact} onChange={(event) => setReservationForm({ ...reservationForm, customer_contact: event.target.value })} style={inputStyle}/></label><label>Personas<input required min="1" type="number" value={reservationForm.party_size} onChange={(event) => setReservationForm({ ...reservationForm, party_size: event.target.value })} style={inputStyle}/></label><label>Inicio<input required type="datetime-local" value={reservationForm.starts_at} onChange={(event) => setReservationForm({ ...reservationForm, starts_at: event.target.value })} style={inputStyle}/></label>
    <label>Duración personalizada (minutos)<input min={1} type="number" step="any" placeholder="Predeterminada" value={reservationForm.duration_minutes} onChange={(event) => setReservationForm({ ...reservationForm, duration_minutes: event.target.value })} style={inputStyle}/></label>
    <label>Notas<textarea value={reservationForm.notes} onChange={(event) => setReservationForm({ ...reservationForm, notes: event.target.value })} style={inputStyle}/></label><button className="btn-primary" disabled={working !== null}>{working === 'reserve' ? 'Guardando…' : editingReservationId ? 'Guardar cambios' : 'Confirmar reserva'}</button></form> : confirmation === 'close' || confirmation === 'force_close' ? (
      <div style={{ display: 'grid', gap: 12 }}>
        {closureBalances.map((balance) => <section key={balance.session_id}>
          <h3>Mesas {balance.table_numbers.join(', ')}</h3>
          {balance.pending_items.length ? <ul>{balance.pending_items.map((item) => (
            <li key={item.order_item_id}>{item.item_name} × {item.pending_quantity}</li>
          ))}</ul> : <p>Sin platos pendientes de entrega.</p>}
        </section>)}
        {confirmation === 'force_close' && <label>Motivo obligatorio
          <textarea required disabled={working !== null || closureRetry !== null} value={forceReason} onChange={(event) => setForceReason(event.target.value)} style={inputStyle}/>
        </label>}
        {closureFeedback && <p role="alert" style={{ color: '#ffd278' }}>{closureFeedback}</p>}
        <button className="btn-primary" disabled={working !== null} onClick={() => void sendClosure(confirmation)}>
          {working ? 'Procesando…' : closureRetry ? 'Reintentar cierre' : confirmation === 'force_close' ? 'Aprobar saldo y cerrar' : 'Confirmar cierre'}
        </button>
      </div>
    ) : <button className="btn-secondary" disabled={working !== null} onClick={() => void sendOperation(confirmation)}>
      {working === confirmation ? <><LoaderCircle size={16}/> Procesando…</> : <><CheckCircle2 size={16}/> Confirmar {actionLabel[confirmation].toLowerCase()}</>}
    </button>}</div></div>}
  </section>;
}
