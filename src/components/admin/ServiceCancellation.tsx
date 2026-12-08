'use client';

import { useState, type FormEvent } from 'react';
import { ApiClientError, readApiResponse, requireApiSuccess, staffFetch } from '@/lib/api-client';

type Cancellation = {
  item_id: string;
  session_id: string;
  version: number;
  status: 'cancelled';
  quantity: number;
  reason: string;
  operation_id: string;
};

export default function ServiceCancellation({ itemId, sessionId, itemName, version, pending, disabled, onChanged }: {
  itemId: string;
  sessionId: string;
  itemName: string;
  version: number;
  pending: number;
  disabled: boolean;
  onChanged: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [quantity, setQuantity] = useState(1);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState<Cancellation | null>(null);
  const unavailable = disabled || busy;
  const valid = Number.isInteger(quantity) && quantity > 0 && quantity <= pending && reason.trim().length >= 3;

  function dismiss() {
    setOpen(false);
    setQuantity(1);
    setReason('');
    setError(null);
    setRetry(null);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (unavailable || (!valid && !retry)) return;
    const cancellation: Cancellation = retry ?? {
      item_id: itemId, session_id: sessionId, version, status: 'cancelled',
      quantity, reason: reason.trim(), operation_id: crypto.randomUUID(),
    };
    setBusy(true);
    setError(null);
    try {
      const response = await staffFetch('/api/kds/update', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cancellation),
      });
      requireApiSuccess(response, await readApiResponse<{ error?: string }>(response), 'No se pudo cancelar');
      dismiss();
      void onChanged().catch(() => undefined);
    } catch (failure) {
      const rejected = failure instanceof ApiClientError && failure.status >= 400 && failure.status < 500;
      setRetry(rejected ? null : cancellation);
      setError(failure instanceof Error ? failure.message : 'No se pudo cancelar');
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return <button type="button" className="btn-secondary" disabled={unavailable} onClick={() => setOpen(true)}>
      Cancelar unidades
    </button>;
  }

  return <form onSubmit={(event) => void submit(event)} aria-label={`Cancelar unidades de ${itemName}`}
    style={{ display: 'grid', gap: 8, marginTop: 8 }}>
    <label>
      Unidades a cancelar{' '}
      <input
        type="number" min={1} max={pending} step={1} required value={quantity || ''}
        disabled={unavailable || retry !== null} onChange={(event) => setQuantity(event.target.valueAsNumber)}
        style={{ width: '4rem' }}
      />
    </label>
    <label>
      Motivo de cancelación
      <input
        type="text" minLength={3} required value={reason} disabled={unavailable || retry !== null}
        onChange={(event) => setReason(event.target.value)} style={{ width: '100%' }}
      />
    </label>
    {error && <p role="alert">{error}</p>}
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
      <button type="submit" className="btn-primary" disabled={unavailable || (!valid && !retry)}>
        {busy ? 'Cancelando…' : retry ? 'Reintentar cancelación' : 'Confirmar cancelación'}
      </button>
      <button type="button" className="btn-secondary" disabled={busy} onClick={dismiss}>Volver</button>
    </div>
  </form>;
}
