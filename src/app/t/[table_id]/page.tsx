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
  
  const [step, setStep] = useState<'landing' | 'code'>('landing');
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);
  const [error, setError] = useState('');
  const [reservationRequired, setReservationRequired] = useState(false);

  const [restaurantLogo, setRestaurantLogo] = useState<string | null>(null);
  const [restaurantName, setRestaurantName] = useState<string>('Cargando...');

  // Load branding and restore a valid HttpOnly guest session on this device.
  useEffect(() => {
    async function initialize() {
      if (isLocalDemo()) {
        setRestaurantName('Casa Teburu');
        setCheckingSession(false);
        return;
      }
      // Escanear el QR abre o recupera la sesión de la mesa de forma idempotente.
      // El código sigue siendo obligatorio para entrar al menú.
      const scanResponse = await fetch('/api/table/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ table_id }),
      }).catch(() => undefined);
      if (scanResponse?.status === 409) {
        const scanResult = await scanResponse.json().catch(() => ({}));
        setReservationRequired(scanResult.code === 'RESERVATION_ACTIVE');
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

      if (sessionResponse.ok) {
        router.replace(`/t/${table_id}/menu`);
        return;
      }
      setCheckingSession(false);
    }
    void initialize();
  }, [router, table_id]);

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    
    if (!code || !name) {
      setError('Por favor completa todos los campos.');
      return;
    }

    setIsLoading(true);
    if (isLocalDemo()) {
      router.push(`/t/${table_id}/menu`);
      return;
    }
    
    try {
      if (reservationRequired) {
        // A reservation credential validates arrival for this QR/table only.
        // It must never be reused as a session credential at /api/table/join.
        const scan = await fetch('/api/table/scan', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ table_id, reservation_code: code, name }) });
        if (!scan.ok) {
          const scanData = await scan.json().catch(() => ({}));
          throw new Error(scanData.error || 'No se pudo validar la reserva.');
        }
        setError('Llegada registrada. El personal confirmará las mesas y te dar? el PIN de sesión.');
        return;
      }
      const res = await fetch('/api/table/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ table_id, code, name })
      });

      const data = await res.json();

      if (res.ok) {
        router.push(`/t/${table_id}/menu`);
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
              <button className="btn-primary" style={{ width: '100%', marginBottom: '12px' }} onClick={() => setStep('code')}>
                Activar Mesa
              </button>
            </div>
          </div>
        ) : (
          <div className={`${styles.formContent} animate-fade-up`}>
            <button className={styles.backBtn} onClick={() => setStep('landing')}>
              <ChevronLeft size={20} /> Volver
            </button>
            
            <div className={styles.headerForm}>
              <h2>{reservationRequired ? 'Validar reserva' : 'Unirse a la Mesa'}</h2>
              <p className={styles.tableRef}>Mesa Ref: <strong>{table_id.slice(0, 4).toUpperCase()}</strong></p>
            </div>

            <form onSubmit={handleJoin} className={styles.form}>
              <div className={styles.inputGroup}>
                <label htmlFor="code">{reservationRequired ? 'Código exclusivo de reserva' : 'Código de acceso'}</label>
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
                <span className={styles.hint}>{reservationRequired ? 'Úsalo solo para validar tu llegada en esta mesa; no es un código de sesión.' : 'Dile a un mesero que te dé el código de sesión de la mesa'}</span>
              </div>

              <div className={styles.inputGroup}>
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
              </div>

              {error && <div className={styles.errorMessage}>{error}</div>}

              <button type="submit" className="btn-primary" disabled={isLoading} style={{ width: '100%', marginTop: '16px' }}>
                {isLoading ? 'Conectando...' : (
                  <>
                    Entrar al menú <ArrowRight size={20} />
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
