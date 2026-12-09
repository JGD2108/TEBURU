import { useState } from 'react';
import styles from './menu.module.css';

export default function SessionPin({ tableId, sessionId }: { tableId: string; sessionId: string }) {
  const [pin, setPin] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);

  const revealPin = async () => {
    setMessage('');
    setLoading(true);
    try {
      const params = new URLSearchParams({ table_id: tableId, session_id: sessionId });
      const response = await fetch('/api/table/session-pin?' + params);
      if (!response.ok) throw new Error();
      const data = await response.json();
      setPin(data.pin);
    } catch {
      setMessage('No pudimos consultar el PIN de sesión.');
    } finally {
      setLoading(false);
    }
  };

  const copyPin = async () => {
    try {
      await navigator.clipboard.writeText(pin);
      setMessage('PIN copiado.');
    } catch {
      setMessage('Puedes seleccionar el PIN y copiarlo.');
    }
  };

  return (
    <div className={styles.sessionPin}>
      {pin && <p role="status">PIN de sesión <strong>{pin}</strong></p>}
      {pin && <button className="btn-secondary" onClick={() => void copyPin()}>Copiar PIN</button>}
      <button className="btn-secondary" disabled={loading} onClick={() => {
        if (pin) {
          setPin('');
          setMessage('');
        } else void revealPin();
      }}>
        {pin ? 'Ocultar PIN' : loading ? 'Consultando PIN…' : 'Ver PIN de sesión'}
      </button>
      {message && <p role="status">{message}</p>}
    </div>
  );
}
