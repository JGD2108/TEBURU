'use client';

import { useState } from 'react';

type ProposedTable = { id: string; table_number: number; capacity: number };
type Proposal = { restaurant: string; timezone: string; tables: ProposedTable[] | null; access_code?: string; management_token?: string; alternatives?: { starts_at: string; tables: ProposedTable[] }[] };
export default function Reservar() {
  const [slug, setSlug] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [party, setParty] = useState(2);
  const [when, setWhen] = useState('');
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(action: 'preview' | 'book') {
    setBusy(true); setMessage('');
    try {
      const response = await fetch('/api/reservations', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, slug, customer_name: name, customer_contact: phone, party_size: party, starts_at: when, table_ids: proposal?.tables?.map(t => t.id) }) });
      const result = await response.json();
      setProposal(result.data ?? null);
      if (!response.ok) setMessage(result.error || 'No se pudo completar la solicitud.');
      else if (!result.data.tables) setMessage('No hay mesas suficientes en ese horario.');
    } catch { setMessage('No se pudo conectar. Inténtalo de nuevo.'); }
    finally { setBusy(false); }
  }
  function clearProposal() { setProposal(null); setMessage(''); }
  return <main className="container" style={{ maxWidth: 560, paddingBlock: 40 }}><h1>Solicitar una reserva</h1><p>Ingresa la fecha y hora local del restaurante.</p>
    <form onSubmit={event => { event.preventDefault(); void submit('preview'); }}>
      <label>Restaurante (identificador)<input required value={slug} onChange={e => { setSlug(e.target.value); clearProposal(); }} /></label>
      <label>Nombre de contacto<input required maxLength={100} value={name} onChange={e => setName(e.target.value)} /></label>
      <label>Teléfono<input required type="tel" maxLength={100} value={phone} onChange={e => setPhone(e.target.value)} /></label>
      <label>Personas<input required type="number" min="1" max="100" value={party} onChange={e => { setParty(Number(e.target.value)); clearProposal(); }} /></label>
      <label>Fecha y hora<input required type="datetime-local" value={when} onChange={e => { setWhen(e.target.value); clearProposal(); }} /></label>
      <button className="btn-primary" disabled={busy || !!proposal?.access_code} type="submit">Consultar disponibilidad</button>
    </form>
    {message && <p role="alert">{message}</p>}
    {proposal?.alternatives?.length ? <section><h2>Otros horarios disponibles</h2>{proposal.alternatives.map(option => <button key={option.starts_at} onClick={() => { setWhen(option.starts_at); setProposal({ ...proposal, tables: option.tables, alternatives: [] }); setMessage(''); }}>{option.starts_at.replace('T', ' ')}</button>)}</section> : null}
    {proposal?.tables && <section><h2>{proposal.restaurant}</h2><p>Zona horaria: {proposal.timezone}</p><p>Mesas propuestas: {proposal.tables.map(t => t.table_number).join(', ')}.</p>{proposal.access_code ? <div role="status"><p>Solicitud recibida. Guarda tu código de reserva: <strong>{proposal.access_code}</strong></p><p>Guarda también este enlace para cambiar o cancelar tu reserva: <a href={`/reservar/gestionar#${proposal.management_token}`}>Gestionar mi reserva</a></p></div> : <button className="btn-primary" disabled={busy} onClick={() => void submit('book')}>Solicitar reserva</button>}</section>}
  </main>;
}
