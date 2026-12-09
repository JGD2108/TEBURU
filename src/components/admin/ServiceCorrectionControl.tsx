'use client';

import { useId, useRef, useState, type FormEvent } from 'react';
import { ApiClientError, readApiResponse, requireApiSuccess, staffFetch } from '@/lib/api-client';

export type CorrectionTarget = {
  session_id: string;
  order_id: string;
  order_item_id: string;
  version: number;
};

type Correction = CorrectionTarget & (
  { kind: 'preparation' }
  | { kind: 'delivery'; assignment_revision: string; delivery_event_id: string }
);
type Attempt = Correction & { quantity: number; reason: string; operation_id: string };

export default function ServiceCorrectionControl({ label, maxQuantity, correction, disabled, onChanged }: {
  label: string;
  maxQuantity: number;
  correction: Correction;
  disabled?: boolean;
  onChanged: () => Promise<void>;
}) {
  const fields = useId();
  const [expanded, setExpanded] = useState(false);
  const [quantity, setQuantity] = useState('1');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState<Attempt | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled || inFlight.current) return;
    const count = Number(quantity);
    if (!retry && (!Number.isInteger(count) || count < 1 || count > maxQuantity || !reason.trim())) return;
    const attempt = retry ?? { ...correction, quantity: count, reason: reason.trim(), operation_id: crypto.randomUUID() };
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      const response = await staffFetch('/api/orders/corrections', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(attempt),
      });
      const payload = await readApiResponse<{ error?: string }>(response);
      requireApiSuccess(response, payload, 'No se pudo registrar la corrección');
      setRetry(null);
      setExpanded(false);
      setQuantity('1');
      setReason('');
      await onChanged().catch(() => setError('Se guardó la corrección. Actualiza la vista para ver el saldo.'));
    } catch (requestError) {
      if (requestError instanceof ApiClientError && !requestError.retryable) {
        setRetry(null);
        setError(requestError.message);
        if (requestError.status === 409) await onChanged().catch(() => undefined);
      } else {
        setRetry(attempt);
        setError('No se pudo recuperar el recibo de la corrección.');
      }
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return <div style={{ marginTop: 6 }}>
    {!expanded && <button type="button" className="btn-secondary" disabled={disabled} onClick={() => setExpanded(true)}>{label}</button>}
    {expanded && <form aria-label={label} onSubmit={(event) => void submit(event)} style={{ display: 'grid', gap: 6 }}>
      <label htmlFor={`${fields}-quantity`}>Unidades a devolver</label>
      <input id={`${fields}-quantity`} type="number" value={quantity} min={1} max={maxQuantity} step={1} required
        disabled={disabled || busy || retry !== null} onChange={(event) => setQuantity(event.target.value)} />
      <label htmlFor={`${fields}-reason`}>Motivo de la corrección</label>
      <textarea id={`${fields}-reason`} value={reason} rows={2} required
        disabled={disabled || busy || retry !== null} onChange={(event) => setReason(event.target.value)} />
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        <button className="btn-primary" type="submit" disabled={disabled || busy || (!retry && !reason.trim())}>
          {retry ? 'Reintentar corrección' : 'Guardar corrección'}
        </button>
        <button className="btn-secondary" type="button" disabled={busy} onClick={() => {
          setExpanded(false);
          setError(null);
        }}>Volver</button>
      </div>
    </form>}
    {error && <p role="status">{error}</p>}
  </div>;
}
