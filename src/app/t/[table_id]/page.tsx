"use client";

import { useState, useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { ArrowRight, ChevronLeft, Building2 } from 'lucide-react';
import styles from './table.module.css';
import DemoBar from '@/components/DemoBar';
import { isLocalDemo } from '@/lib/demo';

export default function TableLogin() {
  const params = useParams();
  const router = useRouter();
  const table_id = params.table_id as string;
  
  const [step, setStep] = useState<'landing' | 'reservation' | 'pin'>('landing');
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);
  const [hasGuestVisit, setHasGuestVisit] = useState(false);
  const [error, setError] = useState('');
  const [reservationId, setReservationId] = useState<string | null>(null);

  const [restaurantLogo, setRestaurantLogo] = useState<string | null>(null);
  const [restaurantName, setRestaurantName] = useState<string>('Cargando...');

  // Load branding and check whether a visit can be resumed on this device.
  useEffect(() => {
    async function initialize() {
      if (isLocalDemo()) {
        setRestaurantName('Casa Teburu');
        setCheckingSession(false);
        return;
      }
      const [settingsResponse, sessionResponse] = await Promise.all([
        fetch(`/api/public/settings?table_id=${encodeURIComponent(table_id)}`),
        fetch(`/api/table/session?table_id=${encodeURIComponent(table_id)}`),
      ]);
      const settingsResult = await settingsResponse.json();
      if (settingsResponse.ok && settingsResult.data) {
        setRestaurantLogo(settingsResult.data.logo_url);
        setRestaurantName(settingsResult.data.name);
      } else setRestaurantName('Teburu');

      setHasGuestVisit(sessionResponse.ok);
      setCheckingSession(false);
    }
    void initialize();
  }, [table_id]);

  const activateTable = async () => {
    setError('');
    if (isLocalDemo()) { setStep('pin'); return; }
    setIsLoading(true);
    try {
      const response = await fetch('/api/table/scan', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ table_id }),
      });
      const result = await response.json();
      if (response.status === 409 && result.code === 'RESERVATION_ACTIVE') setStep('reservation');
      else if (response.ok) setStep('pin');
      else setError(result.error || 'La mesa no está disponible.');
    } catch {
      setError('Error de conexión. Intenta de nuevo.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    
    if (!code || (step === 'pin' && !name.trim())) {
      setError('Por favor completa todos los campos.');
      return;
    }

    setIsLoading(true);
    if (isLocalDemo()) {
      router.push(`/t/${table_id}/menu`);
      return;
    }
    
    try {
      if (step === 'reservation') {
        // A reservation credential validates arrival for this QR/table only.
        // It must never be reused as a session credential at /api/table/join.
        const scan = await fetch('/api/table/scan', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ table_id, reservation_code: code }) });
        const scanData = await scan.json();
        if (!scan.ok) throw new Error(scanData.error || 'No se pudo validar la reserva.');
        setReservationId(scanData.data.reservation_id);
        setCode('');
        setStep('pin');
        return;
      }
      const res = await fetch('/api/table/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ table_id, reservation_id: reservationId ?? undefined, code, name })
      });

      const data = await res.json();

      if (res.ok) {
        router.push(`/t/${data.table_id ?? table_id}/menu`);
      } else {
        setError(data.error || 'Código incorrecto. Verifica con tu mesero.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error de conexión. Intenta de nuevo.');
    } finally {
      setIsLoading(false);
    }
  };

  if (checkingSession) return <main className="screen-centered"><p>Recuperando tu mesa…</p></main>;

  return (
    <main className="screen-centered"><DemoBar active="guest" />
      <div className={`glass-panel animate-fade-up ${styles.loginCard}`}>
        
        {step === 'landing' ? (
          <div className={styles.landingContent}>
            {restaurantLogo ? (
              <img src={restaurantLogo} alt="Restaurant Logo" className={styles.logoImage} />
            ) : (
              <div className={styles.iconWrapper}>
                <Building2 size={48} color="var(--primary)" />
              </div>
            )}
            
            <h1 className={styles.title}>{restaurantName}</h1>
            <p className={styles.subtitle}>Mesa asignada: {table_id.slice(0, 4).toUpperCase()}</p>
            
            <div className={styles.actions}>
              <button className="btn-primary" style={{ width: '100%', marginBottom: '12px' }} disabled={isLoading} onClick={() => hasGuestVisit ? router.push(`/t/${table_id}/menu`) : void activateTable()}>
                {hasGuestVisit ? 'Volver al menú' : 'Activar Mesa'}
              </button>
              <button className="btn-secondary" style={{ width: '100%' }} disabled={isLoading} onClick={() => { setError(''); setStep('reservation'); }}>
                Tengo una reserva
              </button>
              {error && <p role="alert" className={styles.errorMessage}>{error}</p>}
            </div>
          </div>
        ) : (
          <div className={`${styles.formContent} animate-fade-up`}>
            <button className={styles.backBtn} disabled={isLoading} onClick={() => { setCode(''); setError(''); setReservationId(null); setStep('landing'); }}>
              <ChevronLeft size={20} /> Volver
            </button>
            
            <div className={styles.headerForm}>
              <h2>{step === 'reservation' ? 'Validar reserva' : 'Unirse a la Mesa'}</h2>
              <p className={styles.tableRef}>Mesa Ref: <strong>{table_id.slice(0, 4).toUpperCase()}</strong></p>
            </div>

            {reservationId && <p role="status">Llegada registrada. El personal confirmará las mesas y te dará el PIN de sesión.</p>}
            <form onSubmit={handleJoin} className={styles.form}>
              <div className={styles.inputGroup}>
                <label htmlFor="code">{step === 'reservation' ? 'Código de reserva' : 'PIN de sesión'}</label>
                <input 
                  type="text" 
                  id="code"
                  placeholder="Ej. 123456"
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                  inputMode="numeric"
                  maxLength={6}
                  className={styles.input}
                  autoComplete="off"
                />
                <span className={styles.hint}>{step === 'reservation' ? 'Registra la llegada de todo tu grupo.' : 'Pide al personal el PIN de la sesión.'}</span>
              </div>

              {step === 'pin' && <div className={styles.inputGroup}>
                <label htmlFor="name">Tu nombre</label>
                <input 
                  type="text" 
                  id="name"
                  placeholder="¿Cómo te llamas?" 
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className={styles.input}
                  autoComplete="off"
                />
              </div>}

              {error && <p role="alert" className={styles.errorMessage}>{error}</p>}

              <button type="submit" className="btn-primary" disabled={isLoading} style={{ width: '100%', marginTop: '16px' }}>
                {isLoading ? 'Conectando...' : (
                  <>
                    {step === 'reservation' ? 'Registrar llegada' : 'Entrar al menú'} <ArrowRight size={20} />
                  </>
                )}
              </button>
            </form>
          </div>
        )}
      </div>
    </main>
  );
}
