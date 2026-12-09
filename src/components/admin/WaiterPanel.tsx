import { useCallback, useEffect, useRef, useState } from 'react';
import { staffFetch } from '@/lib/api-client';
import type { ClosureBalance } from '@/lib/table-operations-types';
import { byLongestServiceWait, type DeliveryAlert, type ReadyCourseAlert, type ReadyItemAlert } from '@/lib/ready-item-alerts';
import { supabase } from '@/lib/supabase';
import type { DeliveryMode } from '@/lib/service-eligibility';
import ServiceCancellation from './ServiceCancellation';
import GuestRecoveryReset from './GuestRecoveryReset';
import DeliveryHistory, { type DeliveryHistoryEntry } from './DeliveryHistory';
import { AlertCircle, BellRing, CheckCircle2, ChevronDown, ChevronRight, Key, PackageCheck, QrCode, RefreshCw, UserPlus, X } from 'lucide-react';

type TableRecord = {
  id: string; table_number: number; capacity?: number; status: string; session_access_code?: string | null;
  payer_roulette?: { winner_name: string; total: number; created_at: string } | null;
  needs_attention?: boolean; assigned_waiter_id?: string | null; assigned_waiter_name?: string | null;
  assigned_waiter?: { name?: string | null; email?: string | null } | null; assigned_to_me?: boolean; is_owned?: boolean; is_assigned_to_current_staff?: boolean;
  group_table_numbers?: number[]; active_orders?: OrderRecord[];
  current_session_id?: string | null; assignment_revision?: string | null; can_correct_deliveries?: boolean; can_manage_delivery?: boolean;
};
type OrderItem = { service_course_name?: string; id?: string; item_id?: string; order_item_id?: string; quantity?: number; ready_quantity?: number; served_quantity?: number; pending_quantity?: number; item_name?: string | null; menu_item?: string | null; notes?: string | null; special_instructions?: string | null; status?: string | null; kitchen_status?: string | null; version?: number; delivery_history?: DeliveryHistoryEntry[] };
type OrderRecord = { order_id: string; delivery_mode: DeliveryMode; delivery_mode_locked: boolean; service_revision: string; customer_name?: string | null; status?: string | null; notes?: string | null; items?: OrderItem[] };
type CheckoutAttempt = { table_id: string; session_id: string; operation_id: string; assignment_revision: string };
type DeliveryAttempt = {
  path: '/api/orders/deliver' | '/api/orders/delivery-mode';
  method: 'POST' | 'PATCH';
  body: Record<string, string | number>;
};
type OpenBillSplit = {
  id: string; session_id: string; assignment_revision: string; status: 'requested' | 'acknowledged';
  table_number: number; total: number; participants: { name: string; amount: number }[];
};
type BillSplitAttempt = Pick<OpenBillSplit, 'id' | 'session_id' | 'assignment_revision'> & {
  operation_id: string; expected_status: OpenBillSplit['status']; status: 'acknowledged' | 'completed' | 'cancelled';
};
type AssignmentNotice = { id: string; kind: string; table_ids?: string[]; created_at: string };
type SalonPayload = { data?: TableRecord[]; ready_item_alerts?: ReadyItemAlert[]; ready_course_alerts?: ReadyCourseAlert[]; error?: string };

const selfAssignEndpoint = '/api/table/assign';
const orderStatusLabel = (status?: string | null) => ({ pending: 'Pendiente', preparing: 'En preparación', ready: 'Listo para entregar', delivered: 'Entregado', cancelled: 'Cancelado' }[status ?? ''] ?? status ?? 'Sin estado');

const alertKey = (alert: DeliveryAlert) => alert.kind === 'item' ? alert.order_item_id : `${alert.order_id}:${alert.service_course_id}`;
const deliveryModeLabel: Record<DeliveryMode, string> = { as_ready: 'A medida que estén listos', by_course: 'Por tiempo de servicio' };

function ServiceWaitLabel({ alert }: { alert: DeliveryAlert }) {
  const seconds = Math.floor(alert.wait_ms / 1000);
  return <span style={{ color: alert.is_delayed ? '#ffd083' : 'var(--text-muted)' }}>
    {alert.is_delayed && <strong>Demora · </strong>}
    {Math.floor(seconds / 60)} min {seconds % 60} s de espera
  </span>;
}

function DeliveryConfirmation({ alert, disabled, onConfirm }: {
  alert: DeliveryAlert;
  disabled: boolean;
  onConfirm: (alert: DeliveryAlert, quantity: number) => void;
}) {
  const [requestedQuantity, setRequestedQuantity] = useState(1);
  const quantity = alert.kind === 'course' ? alert.servable_quantity : Math.min(requestedQuantity, alert.servable_quantity);
  return <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
    {alert.kind === 'item' && alert.servable_quantity > 1 && <input
      type="number" min={1} max={alert.servable_quantity} value={quantity || ''}
      style={{ width: '4rem' }} disabled={disabled}
      aria-label={`Unidades a servir de ${alert.item_name}`}
      onChange={(event) => setRequestedQuantity(Number(event.target.value))}
    />}
    <button
      className="btn-primary" disabled={disabled || !Number.isInteger(quantity) || quantity < 1}
      onClick={() => onConfirm(alert, quantity)}
      style={{ display: 'flex', alignItems: 'center', gap: 6 }}
    ><PackageCheck size={16} /> {alert.kind === 'course' ? 'Entregar tiempo completo' : 'Confirmar entrega'}</button>
  </div>;
}

export default function WaiterPanel({ role, restaurantId }: { role: 'admin' | 'waiter'; restaurantId: string }) {
  const [tables, setTables] = useState<TableRecord[]>([]);
  const [billSplits, setBillSplits] = useState<OpenBillSplit[]>([]);
  const [splitRetry, setSplitRetry] = useState<BillSplitAttempt | null>(null);
  const [splitFeedback, setSplitFeedback] = useState<string | null>(null);
  const [splitBusy, setSplitBusy] = useState(false);
  const splitInFlight = useRef(false);
  const [loading, setLoading] = useState(true);
  const [selectedTableIds, setSelectedTableIds] = useState<string[]>([]);
  const [openTableIds, setOpenTableIds] = useState<string[]>([]);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [assigningTableId, setAssigningTableId] = useState<string | null>(null);
  const [readyAlerts, setReadyAlerts] = useState<DeliveryAlert[]>([]);
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [checkoutRetry, setCheckoutRetry] = useState<CheckoutAttempt | null>(null);
  const [checkoutFeedback, setCheckoutFeedback] = useState<string | null>(null);
  const checkoutInFlight = useRef(false);
  const [deliveryBusy, setDeliveryBusy] = useState(false);
  const [deliveryRetry, setDeliveryRetry] = useState<DeliveryAttempt | null>(null);
  const [deliveryError, setDeliveryError] = useState<string | null>(null);
  const deliveryInFlight = useRef(false);
  const [alertsOpen, setAlertsOpen] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [assignmentNotices, setAssignmentNotices] = useState<AssignmentNotice[]>([]);
  const seenAlertIds = useRef(new Set<string>());
  const latestLoad = useRef(0);

  const isOwnedByMe = useCallback((table: TableRecord) => table.is_assigned_to_current_staff === true || table.assigned_to_me === true || table.is_owned === true || (Boolean(currentUserId) && table.assigned_waiter_id === currentUserId), [currentUserId]);

  const loadTables = useCallback(async () => {
    const load = ++latestLoad.current;
    setLoading(true);
    try {
      const [res, billsRes, noticesRes] = await Promise.all([staffFetch('/api/salon'), staffFetch('/api/bill-splits'), role === 'waiter' ? staffFetch('/api/table/notifications') : Promise.resolve(null)]);
      const payload = await res.json() as SalonPayload;
      if (!res.ok) throw new Error(payload.error || 'No se pudo actualizar el salón');
      if (load !== latestLoad.current) return;
      if (Array.isArray(payload.data)) { setTables(payload.data); setSyncError(null); }
      const nextAlerts = [...(payload.ready_item_alerts ?? []), ...(payload.ready_course_alerts ?? [])].sort(byLongestServiceWait);
      if (nextAlerts.some((alert) => !seenAlertIds.current.has(alertKey(alert)))) setAlertsOpen(true);
      seenAlertIds.current = new Set(nextAlerts.map(alertKey));
      setReadyAlerts(nextAlerts);

      const [bills, notices] = await Promise.all([
        billsRes.ok ? billsRes.json() : null, noticesRes?.ok ? noticesRes.json() : null,
      ]);
      if (load === latestLoad.current) {
        if (bills) setBillSplits(bills.data ?? []);
        if (notices) setAssignmentNotices(notices.data ?? []);
      }
    } catch (err) {
      if (load === latestLoad.current) setSyncError(err instanceof Error ? err.message : 'No se pudo sincronizar el salón');
    } finally {
      if (load === latestLoad.current) setLoading(false);
    }
  }, [role]);

  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => setCurrentUserId(data.session?.user.id ?? null));
    void loadTables();
    const interval = setInterval(() => void loadTables(), 10000);
    return () => { latestLoad.current++; clearInterval(interval); };
  }, [loadTables]);

  useEffect(() => {
    let refreshTimer: number | undefined;
    const refreshFromRealtime = () => {
      window.clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(() => void loadTables(), 250);
    };
    const channel = supabase.channel('teburu-waiter-ready-items')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'order_items', filter: `restaurant_id=eq.${restaurantId}` }, refreshFromRealtime)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders', filter: `restaurant_id=eq.${restaurantId}` }, refreshFromRealtime)
      .subscribe();
    return () => { window.clearTimeout(refreshTimer); void supabase.removeChannel(channel); };
  }, [loadTables, restaurantId]);

  const assignmentLabel = (table: TableRecord) => !table.assigned_waiter_id ? 'Sin asignar' : isOwnedByMe(table) ? 'Asignada a mí' : `Asignada a ${table.assigned_waiter_name || table.assigned_waiter?.name || table.assigned_waiter?.email || 'otro mesero'}`;

  const assignTable = async (tableId: string) => {
    setAssigningTableId(tableId);
    try {
      const res = await staffFetch(selfAssignEndpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ table_id: tableId }) });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || 'La mesa ya fue asignada a otro mesero');
      await loadTables();
    } catch (err) { window.alert(err instanceof Error ? err.message : 'No se pudo asignar la mesa'); await loadTables(); } finally { setAssigningTableId(null); }
  };

  const activateTables = async (tableIds: string[]) => {
    try {
      const res = await staffFetch('/api/table/activate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ table_ids: tableIds }) });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || 'No se pudo activar la mesa');
      setSelectedTableIds([]); await loadTables();
    } catch (err) { window.alert(err instanceof Error ? err.message : 'No se pudo activar la mesa'); await loadTables(); }
  };
  const toggleTable = (id: string) => setSelectedTableIds((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
  const toggleOrders = (id: string) => setOpenTableIds((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);

  const clearNeedsAttention = async (tableId: string) => {
    try {
      const res = await staffFetch('/api/table/attention/acknowledge', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ table_id: tableId }) });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || 'No se pudo apagar el llamado');
      await loadTables();
    } catch (err) { window.alert(err instanceof Error ? err.message : 'No se pudo apagar el llamado'); }
  };
  const checkout = async (attempt: CheckoutAttempt) => {
    if (checkoutInFlight.current) return;
    checkoutInFlight.current = true;
    setCheckoutBusy(true);
    setCheckoutFeedback(null);
    try {
      const res = await staffFetch('/api/table/checkout', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(attempt),
      });
      const payload = await res.json() as { error?: string; closures?: ClosureBalance[] };
      if (res.status >= 500) throw new Error(payload.error);
      setCheckoutRetry(null);
      if (!res.ok) {
        const balance = payload.closures?.[0];
        const details = balance?.pending_items.map((item) => `${item.item_name} × ${item.pending_quantity}`).join(', ');
        setCheckoutFeedback(details
          ? `Mesas ${balance?.table_numbers.join(', ')} · Pendientes de entrega: ${details}`
          : payload.error ?? 'No se pudo cerrar la sesión.');
      } else {
        setCheckoutFeedback('Se cerró la sesión y se liberó el grupo de mesas.');
      }
      await loadTables();
    } catch {
      setCheckoutRetry(attempt);
      setCheckoutFeedback('No se pudo confirmar el cierre. Reintenta para recuperar su recibo.');
    } finally {
      checkoutInFlight.current = false;
      setCheckoutBusy(false);
    }
  };

  const handleCheckout = (table: TableRecord) => {
    if (!table.current_session_id || table.assignment_revision == null || checkoutRetry) return;
    const numbers = table.group_table_numbers?.length ? table.group_table_numbers : [table.table_number];
    if (!window.confirm(`¿Cerrar la sesión de las mesas ${numbers.join(', ')} y liberarlas para el siguiente servicio?`)) return;
    void checkout({
      table_id: table.id, session_id: table.current_session_id,
      assignment_revision: table.assignment_revision, operation_id: crypto.randomUUID(),
    });
  };
  const submitDelivery = async (attempt: DeliveryAttempt) => {
    if (deliveryInFlight.current) return;
    deliveryInFlight.current = true;
    setDeliveryBusy(true);
    setDeliveryError(null);
    try {
      const res = await staffFetch(attempt.path, {
        method: attempt.method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(attempt.body),
      });
      const payload = await res.json() as { error?: string };
      if (res.status >= 500) throw new Error(payload.error);
      setDeliveryRetry(null);
      if (!res.ok) setDeliveryError(payload.error || 'No se pudo actualizar la entrega');
      await loadTables();
    } catch {
      setDeliveryRetry(attempt);
      setDeliveryError('No se pudo confirmar la acción de entrega.');
    } finally {
      deliveryInFlight.current = false;
      setDeliveryBusy(false);
    }
  };

  const confirmDelivery = (alert: DeliveryAlert, quantity: number) => {
    const { session_id, order_id, assignment_revision, service_revision } = alert;
    void submitDelivery({
      path: '/api/orders/deliver', method: 'POST',
      body: {
        session_id, order_id, assignment_revision, service_revision, operation_id: crypto.randomUUID(),
        ...(alert.kind === 'item' ? { order_item_id: alert.order_item_id, version: alert.version, quantity }
          : { service_course_id: alert.service_course_id }),
      },
    });
  };

  const changeDeliveryMode = (table: TableRecord, order: OrderRecord, delivery_mode: DeliveryMode) => {
    if (!table.current_session_id || !table.assignment_revision) return;
    void submitDelivery({
      path: '/api/orders/delivery-mode', method: 'PATCH',
      body: {
        session_id: table.current_session_id, assignment_revision: table.assignment_revision,
        order_id: order.order_id, service_revision: order.service_revision, delivery_mode, operation_id: crypto.randomUUID(),
      },
    });
  };
  const deliveryDisabled = deliveryBusy || deliveryRetry !== null;

  const submitBillSplit = async (attempt: BillSplitAttempt) => {
    if (splitInFlight.current) return;
    splitInFlight.current = true;
    setSplitBusy(true);
    setSplitFeedback(null);
    try {
      const response = await staffFetch('/api/bill-splits', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(attempt),
      });
      const payload = await response.json();
      if (response.status >= 500) throw new Error(payload.error);
      setSplitRetry(null);
      if (!response.ok) setSplitFeedback(payload.error ?? 'No se pudo actualizar la solicitud');
      await loadTables();
    } catch {
      setSplitRetry(attempt);
      setSplitFeedback('No se pudo confirmar la actualización de cobro.');
    } finally {
      setSplitBusy(false);
      splitInFlight.current = false;
    }
  };
  const updateBillSplit = (bill: OpenBillSplit, status: BillSplitAttempt['status']) => {
    const { id, session_id, assignment_revision, status: expected_status } = bill;
    void submitBillSplit({ id, session_id, assignment_revision, expected_status, status, operation_id: crypto.randomUUID() });
  };
  const acknowledgeAssignmentNotices = async () => {
    const ids = assignmentNotices.map((notice) => notice.id);
    if (!ids.length) return;
    await staffFetch('/api/table/notifications', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ notification_ids: ids }) });
    setAssignmentNotices([]);
  };

  if (loading && tables.length === 0) return <div>Cargando salón...</div>;
  const alertColor = readyAlerts.some((alert) => alert.is_delayed) ? '#ffd083' : '#2ed573';

  return <div className="animate-fade-up">
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap', marginBottom: '20px' }}><div><h2 style={{ fontSize: '2rem', marginBottom: '8px' }}>Salón y Mesas</h2><p style={{ color: 'var(--text-muted)' }}>Consulta todo el salón y toma únicamente las mesas sin responsable.</p></div><div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}><button className="btn-secondary" onClick={() => setAlertsOpen((open) => !open)} aria-expanded={alertsOpen} aria-label={`${readyAlerts.length} alertas de platos listos`} style={{ display: 'flex', alignItems: 'center', gap: '8px', borderColor: readyAlerts.length ? alertColor : undefined, color: readyAlerts.length ? alertColor : undefined }}><BellRing size={18} /> Listos <strong style={{ background: readyAlerts.length ? alertColor : 'rgba(255,255,255,.12)', color: readyAlerts.length ? '#102217' : 'inherit', borderRadius: '999px', minWidth: '22px', textAlign: 'center' }}>{readyAlerts.length}</strong></button><button className="btn-secondary" onClick={() => void loadTables()} style={{ display: 'flex', alignItems: 'center', gap: '8px' }}><RefreshCw size={18} /> Actualizar</button></div></div>
    {syncError && <div role="status" style={{ marginBottom: '12px', padding: '10px 12px', borderRadius: '8px', color: '#ffd083', background: 'rgba(255,165,2,.1)', border: '1px solid #ffa502' }}>La sincronización se reintentará automáticamente: {syncError}</div>}
    {assignmentNotices.length > 0 && <div role="status" style={{ marginBottom: '12px', padding: '12px 14px', borderRadius: '8px', color: '#dfffea', background: 'rgba(46,213,115,.12)', border: '1px solid #2ed573', display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center' }}><span>La responsabilidad de {assignmentNotices.length} mesa(s) cambió. Revisa el salón.</span><button className="btn-secondary" onClick={() => void acknowledgeAssignmentNotices()}>Marcar como leídas</button></div>}
    {checkoutFeedback && <div role="status" style={{ marginBottom: 12 }}>
      {checkoutFeedback} {checkoutRetry && <button className="btn-secondary" disabled={checkoutBusy} onClick={() => void checkout(checkoutRetry)}>Reintentar cierre</button>}
    </div>}
    {deliveryError && <div role="status" style={{ marginBottom: 12 }}>
      {deliveryError} {deliveryRetry && <button className="btn-secondary" disabled={deliveryBusy} onClick={() => void submitDelivery(deliveryRetry)}>Reintentar</button>}
    </div>}
    {alertsOpen && <section aria-label="Alertas de platos listos" style={{ marginBottom: 24, padding: 16, borderRadius: 12, border: '1px solid #2ed573', background: 'rgba(46,213,115,.08)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginBottom: readyAlerts.length ? 12 : 0 }}>
        <strong>Platos listos para servir</strong>
        <button className="btn-secondary" onClick={() => setAlertsOpen(false)} aria-label="Cerrar alertas"><X size={16} /></button>
      </div>
      {readyAlerts.length ? <div style={{ display: 'grid', gap: 8 }}>
        {readyAlerts.map((alert) => <article key={alertKey(alert)} style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12, padding: 10, borderRadius: 8, background: 'var(--bg-surface)',
          border: alert.is_delayed ? '1px solid #ffa502' : '1px solid transparent' }}>
          <div>
            <strong>Mesa {alert.table_number}</strong> · {alert.kind === 'course' ? alert.service_course_name : alert.item_name} · {alert.servable_quantity} listas
            {alert.kind === 'item' ? ` · ${alert.pending_quantity} pendientes`
              : <div>{alert.lines.map(({ item_name, quantity }) => `${quantity}× ${item_name}`).join(', ')}</div>}
            <div><ServiceWaitLabel alert={alert} /></div>
          </div>
          <DeliveryConfirmation alert={alert} disabled={deliveryDisabled} onConfirm={confirmDelivery} />
        </article>)}
      </div> : <p style={{ margin: 0, color: 'var(--text-muted)' }}>No hay platos listos pendientes para tus mesas.</p>}
    </section>}
    {selectedTableIds.length > 0 && <div style={{ marginBottom: '24px', display: 'flex', gap: '12px', alignItems: 'center', padding: '14px', borderRadius: '10px', background: 'rgba(255,255,255,0.05)' }}><span>{selectedTableIds.length} mesa(s) seleccionada(s)</span><button className="btn-primary" onClick={() => void activateTables(selectedTableIds)}>Activar {selectedTableIds.length > 1 ? 'como grupo' : 'mesa'}</button><button className="btn-secondary" onClick={() => setSelectedTableIds([])}>Cancelar</button></div>}
    {splitFeedback && <div role="status" style={{ marginBottom: 12 }}>
      {splitFeedback} {splitRetry && <button className="btn-secondary" disabled={splitBusy} onClick={() => void submitBillSplit(splitRetry)}>Reintentar actualización</button>}
    </div>}
    {billSplits.length > 0 && <section style={{ marginBottom: '28px' }}><h3 style={{ marginBottom: '12px' }}>Solicitudes de cobro</h3><div style={{ display: 'grid', gap: '12px' }}>{billSplits.map((bill) => <article key={bill.id} style={{ padding: '16px', borderRadius: '12px', border: '1px solid #ffa502', background: 'rgba(255,165,2,.08)' }}><div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}><strong>Mesa {bill.table_number} · ${Number(bill.total).toFixed(2)}</strong><span style={{ color: '#ffa502' }}>{bill.status === 'requested' ? 'Nueva solicitud' : 'En atención'}</span></div><div style={{ display: 'grid', gap: '5px', margin: '12px 0', color: 'var(--text-muted)' }}>{bill.participants.map((participant) => <span key={participant.name}>{participant.name}: ${Number(participant.amount).toFixed(2)}</span>)}</div><div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>{bill.status === 'requested' && <button className="btn-primary" disabled={splitBusy || splitRetry !== null} onClick={() => updateBillSplit(bill, 'acknowledged')}>Estoy atendiendo</button>}<button className="btn-secondary" disabled={splitBusy || splitRetry !== null} onClick={() => updateBillSplit(bill, 'completed')}>Cobro completado</button><button className="btn-secondary" disabled={splitBusy || splitRetry !== null} onClick={() => updateBillSplit(bill, 'cancelled')}>Cancelar</button></div></article>)}</div></section>}
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: '24px' }}>{tables.map((table) => {
      const owned = isOwnedByMe(table); const canAcknowledgeAttention = role === 'admin' || owned; const ordersOpen = openTableIds.includes(table.id); const orders = table.active_orders ?? []; const statusLabel = table.status === 'occupied' ? 'Ocupada' : 'Disponible';
      return <div key={table.id} role="region" aria-label={`Mesa ${table.table_number}`} style={{ background: 'var(--bg-surface)', padding: '24px', borderRadius: '12px', border: table.needs_attention ? '2px solid #ffa502' : '1px solid var(--border-color)', position: 'relative' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '16px' }}><div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}><div style={{ width: '48px', height: '48px', borderRadius: '12px', background: table.status === 'occupied' ? 'rgba(255,71,87,0.1)' : 'rgba(255,255,255,0.05)', color: table.status === 'occupied' ? 'var(--primary)' : 'white', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.2rem', fontWeight: 'bold' }}>{table.table_number}</div><div><h3 style={{ margin: 0, fontSize: '1.2rem' }}>Mesa {table.table_number}</h3><span style={{ fontSize: '0.8rem', color: table.status === 'occupied' ? 'var(--primary)' : 'var(--text-muted)' }}>{statusLabel}{table.capacity ? ` · ${table.capacity} lugares` : ''}</span><span style={{ display: 'block', fontSize: '0.8rem', color: owned ? '#2ed573' : table.assigned_waiter_id ? '#ffa502' : 'var(--text-muted)', marginTop: '4px' }}>{assignmentLabel(table)}</span>{table.group_table_numbers?.length && table.group_table_numbers.length > 1 ? <span style={{ display: 'block', fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '3px' }}>Grupo: mesas {table.group_table_numbers.join(', ')}</span> : null}</div></div>{table.needs_attention && <div style={{ background: '#ffa502', color: 'black', padding: '4px 8px', borderRadius: '4px', fontSize: '0.8rem', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '4px' }}><AlertCircle size={14} /> ¡Llamado!</div>}</div>
        {table.status === 'occupied' && <div style={{ marginBottom: 24 }}>
          <button className="btn-secondary" onClick={() => toggleOrders(table.id)} aria-expanded={ordersOpen} style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span>Pedidos de la sesión ({orders.length})</span>{ordersOpen ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
          </button>
          {ordersOpen && <div style={{ marginTop: 10, maxHeight: 300, overflowY: 'auto' }}>
            {orders.length ? <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 8 }}>
              {orders.map((order) => <li key={order.order_id} style={{ background: 'rgba(255,255,255,0.03)', padding: 10, borderRadius: 6, fontSize: '.85rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                  <strong style={{ color: 'var(--primary)' }}>{order.customer_name || 'Cliente'}</strong>
                  <span style={{ color: order.status === 'ready' ? '#2ed573' : '#ffa502' }}>{orderStatusLabel(order.status)}</span>
                </div>
                {table.can_manage_delivery && !order.delivery_mode_locked &&
                  order.items?.some((item) => (item.pending_quantity ?? 0) > 0) ?
                  <label style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 8 }}>
                    Modalidad de entrega
                    <select value={order.delivery_mode} disabled={deliveryDisabled}
                      onChange={(event) => changeDeliveryMode(table, order, event.target.value as DeliveryMode)}>
                      {Object.entries(deliveryModeLabel).map(([mode, label]) => <option key={mode} value={mode}>{label}</option>)}
                    </select>
                  </label> : <div style={{ marginTop: 8 }}>{deliveryModeLabel[order.delivery_mode]}</div>}
                {readyAlerts.filter((entry) => entry.kind === 'course' && entry.order_id === order.order_id).map((alert) =>
                  <div key={alertKey(alert)} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 8 }}>
                    <strong>{alert.service_course_name} · {alert.servable_quantity} listas</strong>
                    <ServiceWaitLabel alert={alert} />
                    <DeliveryConfirmation alert={alert} disabled={deliveryDisabled} onConfirm={confirmDelivery} />
                  </div>,
                )}
                <ul style={{ margin: '8px 0', paddingLeft: 18 }}>
                  {order.items?.map((item, index) => {
                    const alert = readyAlerts.find((entry) => entry.kind === 'item' && entry.order_item_id === item.order_item_id);
                    const correctionTarget = table.can_correct_deliveries && table.current_session_id &&
                      table.assignment_revision && item.order_item_id && item.version !== undefined
                      ? {
                        session_id: table.current_session_id, assignment_revision: table.assignment_revision,
                        order_id: order.order_id, order_item_id: item.order_item_id, version: item.version,
                      }
                      : null;
                    return <li key={item.order_item_id ?? `${order.order_id}-${index}`}>
                      {item.quantity ?? 1}× {item.item_name ?? item.menu_item ?? 'Platillo sin nombre'}
                      {item.service_course_name && ` · ${item.service_course_name}`}
                      {item.notes || item.special_instructions ? ` · ${item.notes ?? item.special_instructions}` : ''}
                      {item.pending_quantity !== undefined && <div>{item.served_quantity ?? 0} servidas · {item.pending_quantity} pendientes</div>}
                      {role === 'admin' && table.current_session_id && item.order_item_id && item.version !== undefined &&
                        item.pending_quantity !== undefined && item.pending_quantity > 0 && <ServiceCancellation
                          itemId={item.order_item_id} sessionId={table.current_session_id}
                          itemName={item.item_name ?? item.menu_item ?? 'Platillo'}
                          version={item.version} pending={item.pending_quantity} disabled={deliveryDisabled} onChanged={loadTables}
                        />}
                      {alert && <div>
                        <ServiceWaitLabel alert={alert} />
                        <DeliveryConfirmation alert={alert} disabled={deliveryDisabled} onConfirm={confirmDelivery} />
                      </div>}
                      {item.delivery_history && item.delivery_history.length > 0 && <DeliveryHistory
                        entries={item.delivery_history} target={correctionTarget}
                        disabled={deliveryDisabled} onChanged={loadTables}
                      />}
                    </li>;
                  })}
                </ul>
                {order.notes && <div style={{ color: 'var(--text-muted)', fontSize: '.78rem' }}>Nota · {order.notes}</div>}
              </li>)}
            </ul> : <p style={{ fontSize: '.85rem', color: 'var(--text-muted)' }}>Sin pedidos en la sesión.</p>}
          </div>}
        </div>}
        {table.status === 'occupied' && <div style={{ marginBottom: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'rgba(255,255,255,0.05)', padding: 12, borderRadius: 8 }}><div style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Key size={18} color="var(--primary)" /><span style={{ color: 'var(--text-muted)' }}>Código de sesión:</span></div><span style={{ fontSize: '1.2rem', fontWeight: 'bold', letterSpacing: 2 }}>{table.session_access_code || '—'}</span></div>}
        {role === 'waiter' && owned && table.status === 'occupied' && table.can_manage_delivery &&
          table.current_session_id && table.assignment_revision && <GuestRecoveryReset
          key={`${table.current_session_id}:${table.assignment_revision}`}
          visit={{ table_id: table.id, session_id: table.current_session_id, assignment_revision: table.assignment_revision }}
        />}
        {table.payer_roulette && <div role="status" style={{ marginBottom: 12, padding: 10, borderRadius: 8, background: 'rgba(255,165,2,.1)', color: '#ffd278' }}>Ruleta: <strong>{table.payer_roulette.winner_name}</strong> pagará ${Number(table.payer_roulette.total).toFixed(2)}</div>}
        <div style={{ marginTop: 'auto', borderTop: '1px solid var(--border-color)', paddingTop: '16px' }}>{!table.assigned_waiter_id ? <button className="btn-primary" disabled={assigningTableId === table.id} onClick={() => void assignTable(table.id)} style={{ width: '100%', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '8px' }}><UserPlus size={18} />{assigningTableId === table.id ? 'Asignando...' : 'Asignarme'}</button> : owned ? <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>{table.status === 'available' ? <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}><label style={{ display: 'flex', gap: '7px', alignItems: 'center', cursor: 'pointer', color: 'var(--text-muted)', fontSize: '0.85rem' }}><input type="checkbox" checked={selectedTableIds.includes(table.id)} onChange={() => toggleTable(table.id)} /> Combinar</label><button className="btn-primary" onClick={() => void activateTables([table.id])} style={{ flex: 1, display: 'flex', justifyContent: 'center', gap: '8px' }}><QrCode size={18} /> Activar</button></div> : <button className="btn-secondary" disabled={checkoutBusy || checkoutRetry !== null || !table.current_session_id} onClick={() => handleCheckout(table)} style={{ width: '100%', display: 'flex', justifyContent: 'center', gap: '8px', color: 'var(--primary)', borderColor: 'var(--primary)' }}><CheckCircle2 size={18} /> Cerrar sesión</button>}</div> : <div style={{ padding: '12px', borderRadius: '8px', background: 'rgba(255,255,255,0.03)', color: 'var(--text-muted)', fontSize: '0.85rem' }}>Solo lectura: las acciones pertenecen al mesero asignado.</div>}{table.needs_attention && canAcknowledgeAttention && <button className="btn-secondary" onClick={() => void clearNeedsAttention(table.id)} style={{ width: '100%', marginTop: '8px', borderColor: '#ffa502', color: '#ffa502' }}>Apagar Alerta de Llamado</button>}</div>
      </div>;
    })}</div>
  </div>;
}
