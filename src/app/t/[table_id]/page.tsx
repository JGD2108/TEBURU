"use client";

import { useState, useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { ArrowRight, ChevronLeft, Building2 } from 'lucide-react';
import styles from './table.module.css';
import GuestRecoveryForm from './GuestRecoveryForm';
import DemoBar from '@/components/DemoBar';
import { isLocalDemo } from '@/lib/demo';

export default function TableLogin() {
  const params = useParams();
  const tableId = params.table_id as string;
  return <TableEntry key={tableId} table_id={tableId} />;
}

type TableState = 'available' | 'active' | 'reserved' | 'unavailable';

function TableEntry({ table_id }: { table_id: string }) {
  const router = useRouter();
  
  const [step, setStep] = useState<'landing' | 'open' | 'reservation' | 'pin'>('landing');
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);
  const [tableState, setTableState] = useState<TableState>('unavailable');
  const [showRecovery, setShowRecovery] = useState(false);
  const [error, setError] = useState('');
  const [reservationId, setReservationId] = useState<string | null>(null);

  const [restaurantLogo, setRestaurantLogo] = useState<string | null>(null);
  const [restaurantName, setRestaurantName] = useState<string>('Cargando...');

  // Load branding and check whether a visit can be resumed on this device.
  useEffect(() => {
    const controller = new AbortController();
    async function initialize() {
      if (isLocalDemo()) {
        setRestaurantName('Casa Teburu');
        setTableState('active');
        setCheckingSession(false);
        return;
      }
      const query = new URLSearchParams({ table_id });
      const options = { signal: controller.signal };
      try {
        const session = await fetch('/api/table/session?' + query, options);
        if (session.ok) {
          router.replace(`/t/${table_id}/menu`);
          return;
        }
        const [settingsResponse, scanResponse] = await Promise.all([
          fetch('/api/public/settings?' + query, options),
          fetch('/api/table/scan?' + query, options),
        ]);
        const settings = await settingsResponse.json();
        const scan = await scanResponse.json();
        if (controller.signal.aborted) return;
        setRestaurantLogo(settingsResponse.ok ? settings.data?.logo_url ?? null : null);
        setRestaurantName(settingsResponse.ok ? settings.data?.name ?? 'Teburu' : 'Teburu');
        if (scanResponse.ok) setTableState(scan.data.state);
        else setError(scan.error || 'La mesa no está disponible.');
        setCheckingSession(false);
      } catch {
        if (controller.signal.aborted) return;
        setRestaurantName('Teburu');
        setError('No pudimos consultar la mesa. Recarga la página.');
        setCheckingSession(false);
      }
    }
    void initialize();
    return () => controller.abort();
  }, [router, table_id]);

  const submitEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    
    if ((step !== 'open' && !code) || !name.trim()) {
      setError('Por favor completa todos los campos.');
      return;
    }

    setIsLoading(true);
    if (isLocalDemo()) {
      router.push(`/t/${table_id}/menu`);
      return;
    }
    
    try {
      if (step === 'open') {
        const response = await fetch('/api/table/scan', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ table_id, name }),
        });
        const result = await response.json();
        if (response.ok) router.replace(`/t/${table_id}/menu`);
        else if (result.code === 'SESSION_ACTIVE') {
          setTableState('active');
          setStep('pin');
          setError('La mesa se acaba de abrir. Pide el PIN a alguien de tu grupo.');
        } else if (result.code === 'RESERVATION_ACTIVE') {
          setTableState('reserved');
          setStep('reservation');
          setError('La mesa está reservada.');
        } else setError(result.error || 'La mesa no está disponible.');
        return;
      }
      if (step === 'reservation') {
        const scan = await fetch('/api/table/scan', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ table_id, reservation_code: code, name }),
        });
        const scanData = await scan.json();
        if (!scan.ok) throw new Error(scanData.error || 'No se pudo validar la reserva.');
        if (scanData.table_id) {
          router.replace('/t/' + scanData.table_id + '/menu');
          return;
        }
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
        router.replace(`/t/${data.table_id ?? table_id}/menu`);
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
        
        {showRecovery ? (
          <GuestRecoveryForm tableId={table_id} onBack={() => setShowRecovery(false)} />
        ) : step === 'landing' ? (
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
              {(tableState === 'available' || tableState === 'active') && (
                <button className="btn-primary" style={{ width: '100%', marginBottom: '12px' }} onClick={() => { setError(''); setStep(tableState === 'active' ? 'pin' : 'open'); }}>
                  {tableState === 'active' ? 'Unirme' : 'Abrir mesa'}
                </button>
              )}
              {tableState === 'unavailable' && !error && <p className={styles.subtitle}>Esta mesa no está disponible.</p>}
              <button className={tableState === 'reserved' ? 'btn-primary' : 'btn-secondary'} style={{ width: '100%' }} onClick={() => { setError(''); setStep('reservation'); }}>
                Tengo una reserva
              </button>
              {tableState === 'active' && !isLocalDemo() && (
                <button type="button" className="btn-secondary" style={{ width: '100%', marginTop: '12px' }} onClick={() => setShowRecovery(true)}>
                  Recuperar mi acceso
                </button>
              )}
              {error && <p role="alert" className={styles.errorMessage}>{error}</p>}
            </div>
          </div>
        ) : (
          <div className={`${styles.formContent} animate-fade-up`}>
            <button className={styles.backBtn} disabled={isLoading} onClick={() => { setCode(''); setError(''); setReservationId(null); setStep('landing'); }}>
              <ChevronLeft size={20} /> Volver
            </button>
            
            <div className={styles.headerForm}>
              <h2>{step === 'reservation' ? 'Validar reserva' : step === 'open' ? 'Abrir mesa' : 'Unirse a la mesa'}</h2>
              <p className={styles.tableRef}>Mesa Ref: <strong>{table_id.slice(0, 4).toUpperCase()}</strong></p>
            </div>

            {reservationId && <p role="status">Llegada registrada. Cuando la mesa esté lista, pide el PIN de sesión a tu grupo o al personal.</p>}
            <form onSubmit={submitEntry} className={styles.form}>
              {step !== 'open' && <div className={styles.inputGroup}>
                <label htmlFor="code">{step === 'reservation' ? 'Código de reserva' : 'PIN de sesión'}</label>
                <input 
                  type="text" 
                  id="code"
                  placeholder="Ej. 123456"
                  value={code}
                  onChange={(e) => setCode(step === 'reservation'
                    ? e.target.value.replace(/[^0-9a-z]/gi, '').toUpperCase()
                    : e.target.value.replace(/\D/g, ''))}
                  inputMode={step === 'reservation' ? 'text' : 'numeric'}
                  maxLength={step === 'reservation' ? 12 : 6}
                  spellCheck={false}
                  className={styles.input}
                  autoComplete="off"
                />
                <span className={styles.hint}>{step === 'reservation' ? 'Usa el código que recibiste al reservar.' : 'Pide el PIN a alguien de tu grupo o al personal.'}</span>
              </div>}

              <div className={styles.inputGroup}>
                <label htmlFor="name">Tu nombre</label>
                <input 
                  type="text" 
                  id="name"
                  placeholder="¿Cómo te llamas?" 
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className={styles.input}
                  autoComplete="given-name"
                  maxLength={100}
                />
              </div>

              {error && <p role="alert" className={styles.errorMessage}>{error}</p>}

              <button type="submit" className="btn-primary" disabled={isLoading} style={{ width: '100%', marginTop: '16px' }}>
                {isLoading ? 'Conectando...' : (
                  <>
                    {step === 'reservation' ? 'Entrar con mi reserva' : 'Entrar al menú'} <ArrowRight size={20} />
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
