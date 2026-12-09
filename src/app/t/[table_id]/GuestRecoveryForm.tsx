import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ChevronLeft } from 'lucide-react';
import styles from './table.module.css';

export default function GuestRecoveryForm({ tableId, onBack }: { tableId: string; onBack: () => void }) {
  const router = useRouter();
  const [identifier, setIdentifier] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const attemptId = useRef<string | null>(null);

  async function recover(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setLoading(true);
    try {
      attemptId.current ??= crypto.randomUUID();
      const response = await fetch('/api/table/recovery', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ table_id: tableId, recovery_id: identifier, code, attempt_id: attemptId.current }),
      });
      const data = await response.json();
      if (!response.ok) {
        setError(data.error || 'No se pudo recuperar el acceso.');
        return;
      }
      router.replace(`/t/${tableId}/menu`);
    } catch {
      setError('No recibimos la respuesta. Int?ntalo de nuevo.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className={`${styles.formContent} animate-fade-up`}>
      <button type="button" className={styles.backBtn} onClick={onBack} disabled={loading}>
        <ChevronLeft size={20} /> Volver
      </button>
      <div className={styles.headerForm}><h2>Recuperar mi acceso</h2></div>
      <form className={styles.form} method="post" onSubmit={(event) => void recover(event)}>
        <div className={styles.inputGroup}>
          <label htmlFor="recovery-id">Identificador personal</label>
          <input id="recovery-id" className={styles.input} value={identifier} required minLength={12} maxLength={12}
            pattern="[A-F0-9]{12}" autoComplete="off" autoCapitalize="characters" spellCheck={false}
            onChange={(event) => {
              attemptId.current = null;
              setIdentifier(event.target.value.toUpperCase().replace(/[^A-F0-9]/g, ''));
            }} disabled={loading} />
        </div>
        <div className={styles.inputGroup}>
          <label htmlFor="recovery-code">Código personal</label>
          <input id="recovery-code" className={styles.input} value={code} required inputMode="numeric" autoComplete="off"
            pattern="[0-9]{4}" minLength={4} maxLength={4} onChange={(event) => {
              attemptId.current = null;
              setCode(event.target.value.replace(/\D/g, ''));
            }} disabled={loading} />
        </div>
        {error && <p className={styles.errorMessage} role="alert">{error}</p>}
        <button type="submit" className="btn-primary" disabled={loading}>{loading ? 'Recuperando…' : 'Recuperar acceso'}</button>
      </form>
    </div>
  );
}
