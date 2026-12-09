'use client';

import { useEffect, useState } from 'react';

type Reservation = { status: string; party_size?: number; starts_at?: string };
export default function GestionarReserva() {
  const [token, setToken] = useState('');
  const [reservation, setReservation] = useState<Reservation | null>(null);
  const [party, setParty] = useState(1);
  const [when, setWhen] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  async function request(credential: string, action: 'view' | 'cancel' | 'change', startsAt?: string, partySize?: number, signal?: AbortSignal) {
    setBusy(true); setMessage('');
    try {
      const response = await fetch('/api/reservations', { method: 'POST', signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: credential, action, starts_at: startsAt, party_size: partySize }) });
      const result = await response.json();
      if (signal?.aborted) return;
      if (!response.ok) { setMessage(result.error || 'No se pudo gestionar la reserva.'); return; }
      setReservation(result.data);
      if (result.data.party_size) setParty(result.data.party_size);
      if (result.data.starts_at) setWhen(result.data.starts_at);
      if (action !== 'view') setMessage(action === 'cancel' ? 'Reserva cancelada.' : 'Reserva actualizada.');
    } catch {
      if (!signal?.aborted) setMessage('No se pudo conectar. Inténtalo de nuevo.');
    } finally {
      if (!signal?.aborted) setBusy(false);
    }
  }
  useEffect(() => {
    const credential = window.location.hash.slice(1);
    if (!credential) {
      setMessage('Falta el enlace de gestión de la reserva.');
      return;
    }
    const controller = new AbortController();
    setToken(credential);
    void request(credential, 'view', undefined, undefined, controller.signal);
    return () => controller.abort();
  }, []);
  return <main className="container" style={{ maxWidth: 560, paddingBlock: 40 }}><h1>Gestionar reserva</h1>
    {message && <p role="status">{message}</p>}
    {busy && !reservation && <p role="status">Cargando reserva…</p>}
    {reservation && <><p>Estado: {reservation.status}</p>{['pending', 'confirmed'].includes(reservation.status) && <>
      <form onSubmit={event => { event.preventDefault(); void request(token, 'change', when, party); }}>
        <label>Personas<input required type="number" min="1" max="100" value={party} onChange={event => setParty(Number(event.target.value))}/></label>
        <label>Fecha y hora local del restaurante<input required type="datetime-local" value={when} onChange={event => setWhen(event.target.value)}/></label>
        <button className="btn-primary" disabled={busy}>Guardar cambios</button>
      </form>
      <button className="btn-secondary" disabled={busy} onClick={() => void request(token, 'cancel')}>Cancelar reserva</button>
    </>}</>}
  </main>;
}
