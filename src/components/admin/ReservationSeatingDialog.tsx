'use client';

import { useEffect, useState, type CSSProperties, type FormEvent } from 'react';
import { readApiResponse, requireApiSuccess, staffFetch } from '@/lib/api-client';

type SeatingOptions = {
  party_size: number;
  session_id: string | null;
  seated_count: number;
  waiting_count: number;
  available_tables: { id: string; table_number: number; capacity: number }[];
  suggested_table_ids: string[] | null;
};
type SeatingResult = { session_access_code?: string; table_numbers?: number[] };
type SeatingAction =
  | { action: 'resize_party'; party_size: number }
  | { action: 'seat'; table_ids: string[]; initially_seated?: number }
  | { action: 'wait' }
  | { action: 'add_session_tables'; table_ids: string[] };

const messages = {
  resize_party: 'Cantidad actualizada.',
  seat: 'Sesión abierta.',
  wait: 'Espera registrada.',
  add_session_tables: 'Mesas añadidas a la sesión.',
};

const endpoint = '/api/admin/reservations';

async function fetchOptions(reservationId: string, signal?: AbortSignal) {
  const response = await staffFetch(`${endpoint}?seating=${encodeURIComponent(reservationId)}`, { signal });
  const payload = requireApiSuccess(response, await readApiResponse<{ data: SeatingOptions; error?: string }>(response), 'No se pudieron consultar las mesas disponibles.');
  return payload.data;
}

export function ReservationSeatingDialog({ reservation, overlayStyle, panelStyle, onClose, onSaved }: {
  reservation: { id: string; customer_name: string; party_size: number; waiting_since?: string | null };
  overlayStyle: CSSProperties;
  panelStyle: CSSProperties;
  onClose: () => void;
  onSaved: (message: string, data: SeatingResult) => Promise<void>;
}) {
  const [options, setOptions] = useState<SeatingOptions>();
  const [amount, setAmount] = useState(String(reservation.party_size));
  const [selected, setSelected] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    const abort = new AbortController();
    fetchOptions(reservation.id, abort.signal).then(data => {
      setOptions(data);
      setAmount(String(data.party_size));
      setSelected(data.suggested_table_ids ?? []);
    }).catch(reason => {
      if (!abort.signal.aborted) setError(reason.message);
    });
    return () => abort.abort();
  }, [reservation.id]);

  const submit = async (change: SeatingAction) => {
    setSaving(true);
    setError(undefined);
    try {
      const response = await staffFetch(endpoint, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: reservation.id, ...change }),
      });
      const { data } = requireApiSuccess(response, await readApiResponse<{ data: SeatingResult; error?: string }>(response), 'No se pudo completar la acción.');
      await onSaved(messages[change.action], data);
      if (change.action === 'resize_party') {
        const refreshed = await fetchOptions(reservation.id);
        setOptions(refreshed);
        setSelected(refreshed.suggested_table_ids ?? []);
      } else {
        onClose();
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'No se pudo completar la acción.');
    } finally {
      setSaving(false);
    }
  };

  const partySize = Number(amount);
  const changed = options?.party_size !== partySize;
  const capacity = options?.available_tables.filter(table => selected.includes(table.id)).reduce((sum, table) => sum + table.capacity, 0) ?? 0;
  const need = options?.waiting_count ?? partySize;
  const handleResize = (event: FormEvent) => {
    event.preventDefault();
    void submit({ action: 'resize_party', party_size: partySize });
  };

  return <div role="dialog" aria-modal="true" aria-label="Cantidad y mesas del grupo" style={overlayStyle}>
    <div className="glass-panel" style={panelStyle}>
      <h2 style={{ marginTop: 0 }}>{reservation.customer_name}</h2>
      <form onSubmit={handleResize} style={{ display: 'flex', gap: 8, alignItems: 'end', flexWrap: 'wrap' }}>
        <label>
          Cantidad de personas
          <input type="number" min={1} max={100} required value={amount} disabled={saving || !options}
            onChange={event => setAmount(event.target.value)} style={{ display: 'block', width: 100 }} />
        </label>
        <button className="btn-secondary" disabled={saving || !options || !changed}>Guardar cantidad</button>
      </form>
      {!options && !error && <p role="status">Consultando mesas disponibles…</p>}
      {options && <>
        {options.session_id && <p>{options.seated_count} con lugar · {need} en espera</p>}
        {!options.suggested_table_ids && need > 0 && <p>No hay una combinación disponible para todo el grupo.</p>}
        <fieldset disabled={saving || changed} style={{ border: 0, padding: 0, display: 'grid', gap: 8, marginBlock: 16 }}>
          <legend>Capacidad de las mesas seleccionadas · {capacity} personas</legend>
          {options.available_tables.map(table => <label key={table.id}>
            <input type="checkbox" checked={selected.includes(table.id)}
              onChange={() => setSelected(ids => ids.includes(table.id) ? ids.filter(id => id !== table.id) : [...ids, table.id])} />
            {' '}Mesa {table.table_number} · {table.capacity} personas
          </label>)}
          {!options.available_tables.length && <p>No hay mesas disponibles para ofrecer.</p>}
        </fieldset>
      </>}
      {error && <p role="alert">{error}</p>}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        <button className="btn-secondary" disabled={saving} onClick={onClose}>Volver</button>
        {options && (options.session_id
          ? <button className="btn-primary" disabled={saving || changed || !selected.length}
            onClick={() => void submit({ action: 'add_session_tables', table_ids: selected })}>Añadir mesas a la sesión</button>
          : <>
            <button className="btn-secondary" disabled={saving || changed}
              onClick={() => reservation.waiting_since ? onClose() : void submit({ action: 'wait' })}>El grupo sigue esperando</button>
            <button className="btn-primary" disabled={saving || changed || capacity < partySize}
              onClick={() => void submit({ action: 'seat', table_ids: selected })}>El grupo acepta y abre sesión</button>
            {capacity > 0 && capacity < partySize && <button className="btn-primary" disabled={saving || changed}
              onClick={() => void submit({ action: 'seat', table_ids: selected, initially_seated: capacity })}>
              El grupo acepta sentar a {capacity} {capacity === 1 ? 'persona' : 'personas'}
            </button>}
          </>)}
      </div>
    </div>
  </div>;
}
