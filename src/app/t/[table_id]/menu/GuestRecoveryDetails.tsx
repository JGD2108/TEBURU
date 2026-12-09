import { useState } from 'react';
import styles from './menu.module.css';

export default function GuestRecoveryDetails({ tableId, sessionId }: { tableId: string; sessionId: string }) {
  const [credentials, setCredentials] = useState<{ recovery_id: string; code: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function reveal() {
    setError('');
    setLoading(true);
    try {
      const params = new URLSearchParams({ table_id: tableId, session_id: sessionId });
      const response = await fetch('/api/table/recovery?' + params, { cache: 'no-store' });
      if (!response.ok) throw new Error();
      setCredentials(await response.json());
    } catch {
      setError('No pudimos consultar tus datos de recuperación.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className={styles.recoveryProfile} aria-labelledby="guest-profile-title">
      <h3 id="guest-profile-title">Mi perfil</h3>
      <button type="button" className="btn-secondary" aria-expanded={Boolean(credentials)} disabled={loading}
        onClick={() => credentials ? setCredentials(null) : void reveal()}>
        {credentials ? 'Ocultar datos de recuperación' : loading ? 'Consultando…' : 'Ver datos de recuperación'}
      </button>
      {credentials && <div role="status">
        <dl className={styles.recoveryCredentials}>
          <div><dt>Identificador personal</dt><dd>{credentials.recovery_id}</dd></div>
          <div><dt>Código personal</dt><dd>{credentials.code}</dd></div>
        </dl>
        <p className={styles.sectionSubtitle}>Guárdalos en privado para recuperar tu acceso durante la visita. El código cambia cada vez que lo usas.</p>
      </div>}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
