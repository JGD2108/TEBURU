'use client';

import ServiceCorrectionControl, { type CorrectionTarget } from './ServiceCorrectionControl';

export type DeliveryHistoryEntry = {
  id: string;
  quantity: number;
  correctable_quantity: number;
  actor_name: string | null;
  confirmed_at: string | null;
  corrections: { id: string; quantity: number; reason: string; actor_name: string | null }[];
};

export default function DeliveryHistory({ entries, target, disabled, onChanged }: {
  entries: DeliveryHistoryEntry[];
  target: (CorrectionTarget & { assignment_revision: string }) | null;
  disabled: boolean;
  onChanged: () => Promise<void>;
}) {
  return <details style={{ marginTop: 6 }}>
    <summary>Historial de entregas</summary>
    <ul style={{ display: 'grid', gap: 8, marginBlock: 6, paddingLeft: 18 }}>
      {entries.map((entry) => <li key={entry.id}>
        <div>
          {entry.quantity} {entry.quantity === 1 ? 'unidad confirmada' : 'unidades confirmadas'}
          {entry.actor_name && ` · ${entry.actor_name}`}
          {entry.confirmed_at && <> · <time dateTime={entry.confirmed_at}>{new Date(entry.confirmed_at).toLocaleTimeString(undefined, {
            hour: '2-digit', minute: '2-digit',
          })}</time></>}
        </div>
        {entry.corrections.length > 0 && <ul style={{ marginBlock: 4, paddingLeft: 16 }}>
          {entry.corrections.map((correction) => <li key={correction.id}>
            {correction.quantity} {correction.quantity === 1 ? 'unidad devuelta' : 'unidades devueltas'} a pendientes
            {correction.actor_name && ` · ${correction.actor_name}`} · {correction.reason}
          </li>)}
        </ul>}
        {target && entry.correctable_quantity > 0 && <ServiceCorrectionControl
          label="Corregir entrega" maxQuantity={entry.correctable_quantity} disabled={disabled} onChanged={onChanged}
          correction={{ ...target, kind: 'delivery', delivery_event_id: entry.id }}
        />}
      </li>)}
    </ul>
  </details>;
}
