import { useState, type FormEvent } from 'react';
import { readApiResponse, requireApiSuccess, staffFetch } from '@/lib/api-client';

type Profile = { name: string; recovery_id: string };
type Visit = { table_id: string; session_id: string; assignment_revision: string };
const endpoint = '/api/table/recovery/staff';

export default function GuestRecoveryReset({ visit }: { visit: Visit }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [selected, setSelected] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [code, setCode] = useState<string | null>(null);
  const [error, setError] = useState('');

  async function loadProfiles() {
    setOpen(true);
    setBusy(true);
    setError('');
    try {
      const response = await staffFetch(endpoint + '?' + new URLSearchParams(visit));
      const { data } = requireApiSuccess(response,
        await readApiResponse<{ data: Profile[]; error?: string }>(response),
        'No se pudieron consultar los perfiles.');
      setProfiles(data);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'No se pudieron consultar los perfiles.');
    } finally {
      setBusy(false);
    }
  }

  async function resetCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || !confirmed || busy) return;
    setError('');
    setBusy(true);
    try {
      const response = await staffFetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...visit, recovery_id: selected, verbally_confirmed: confirmed }),
      });
      const replacement = requireApiSuccess(response,
        await readApiResponse<{ code: string; error?: string }>(response),
        'No se pudo generar el nuevo código.');
      setCode(replacement.code);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'No se pudo generar el nuevo código.');
      setConfirmed(false);
    } finally {
      setBusy(false);
    }
  }

  function close() {
    setOpen(false);
    setProfiles([]);
    setSelected('');
    setConfirmed(false);
    setCode(null);
    setError('');
  }

  return <div style={{ marginBottom: 12 }}>
    {!open ? <button type="button" className="btn-secondary" onClick={() => void loadProfiles()}>
      Restablecer código personal
    </button> : <div style={{ display: 'grid', gap: 10, padding: 12, border: '1px solid var(--border-color)', borderRadius: 8 }}>
      {error && <div role="alert">{error}</div>}
      {!profiles.length && !error && <div role="status">{busy ? 'Cargando perfiles…' : 'No hay perfiles en esta sesión.'}</div>}
      {code !== null ? <div>
        <p style={{ margin: '0 0 4px' }}>Entrega este código al comensal para que recupere su perfil.</p>
        <output aria-label="Nuevo código personal" style={{ fontSize: '1.25rem', fontWeight: 'bold', letterSpacing: 2 }}>{code}</output>
      </div> : profiles.length > 0 && <form onSubmit={resetCode} style={{ display: 'grid', gap: 10 }}>
        <label>
          Perfil del comensal
          <select value={selected} disabled={busy} onChange={(event) => {
            setSelected(event.target.value);
            setConfirmed(false);
          }} style={{ display: 'block', width: '100%' }}>
            <option value="">Selecciona un perfil</option>
            {profiles.map((profile) => <option key={profile.recovery_id} value={profile.recovery_id}>
              {profile.name} · {profile.recovery_id}
            </option>)}
          </select>
        </label>
        <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
          <input type="checkbox" checked={confirmed} disabled={!selected || busy} onChange={(event) => setConfirmed(event.target.checked)} />
          El comensal confirmó verbalmente su perfil
        </label>
        <button type="submit" className="btn-primary" disabled={!selected || !confirmed || busy}>
          {busy ? 'Generando…' : 'Generar nuevo código'}
        </button>
      </form>}
      <button type="button" className="btn-secondary" disabled={busy} onClick={close}>Cerrar recuperación</button>
    </div>}
  </div>;
}
