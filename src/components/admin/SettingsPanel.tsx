import { useState, useEffect } from 'react';
import { staffFetch } from '@/lib/api-client';
import { AlertTriangle, Save } from 'lucide-react';
import { defaultServiceDelayMinutes } from '@/lib/service-waits';

const reservationMinutes = [
  { key: 'reservation_early_open_minutes', label: 'Margen previo de protección (minutos)', min: 0, max: 180 },
  { key: 'reservation_no_show_minutes', label: 'Tolerancia de llegada (minutos)', min: 1, max: 360 },
  { key: 'reservation_minimum_notice_minutes', label: 'Anticipación mínima (minutos)', min: 0, max: 525600 },
  { key: 'reservation_duration_minutes', label: 'Duración predeterminada (minutos)', min: 1, max: 1440 },
] as const;
const reservationInputStyle = {
  width: '100%', padding: 10, marginTop: 6, background: 'var(--bg-base)', color: 'white',
  border: '1px solid var(--border-color)', borderRadius: 6,
};

export default function SettingsPanel({ isPlatformAdmin = false }: { isPlatformAdmin?: boolean }) {
  const [settings, setSettings] = useState({
    id: '', name: '', logo_url: '', primary_color: '', service_delay_minutes: defaultServiceDelayMinutes,
    reservation_early_open_minutes: 15, reservation_no_show_minutes: 30, reservation_minimum_notice_minutes: 0,
    reservation_duration_minutes: 90, reservation_timezone: 'America/Bogota',
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [resetResult, setResetResult] = useState<string | null>(null);

  const loadSettings = async () => {
    setLoading(true);
    const response = await staffFetch('/api/admin/settings');
    const payload = await response.json();
    if (response.ok && payload.data) setSettings(payload.data);
    setLoading(false);
  };

  useEffect(() => {
    loadSettings();
  }, []);

  const handleSave = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const service_delay_minutes = Number(new FormData(e.currentTarget).get('service_delay_minutes'));
    setSaved(false);
    setSaving(true);
    const response = await staffFetch('/api/admin/settings', {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...settings, service_delay_minutes }),
    });
    if (!response.ok) {
      const payload = await response.json();
      alert(payload.error || 'No se pudieron guardar los ajustes.');
      setSaving(false);
      return;
    }
    
    // Inyectar el color en vivo en el admin también para que vea el cambio inmediato
    if (settings.primary_color) {
      document.documentElement.style.setProperty('--primary', settings.primary_color);
    }
    
    setSaved(true);
    setSaving(false);
  };

  if (loading) return <div>Cargando ajustes...</div>;

  return (
    <div className="animate-fade-up">
      <h2 style={{ fontSize: '1.5rem', marginBottom: '24px' }}>Ajustes Globales y Personalización</h2>

      <form onSubmit={handleSave} style={{ background: 'var(--bg-surface)', padding: '32px', borderRadius: '8px', border: '1px solid var(--border-color)', maxWidth: '600px' }}>
        
        <div style={{ marginBottom: '24px' }}>
          <label style={{ display: 'block', marginBottom: '8px', fontSize: '0.9rem', fontWeight: 600 }}>Nombre del Restaurante</label>
          <input 
            type="text" 
            value={settings.name || ''} 
            onChange={e => setSettings({...settings, name: e.target.value})} 
            style={{ width: '100%', padding: '12px', borderRadius: '6px', background: 'var(--bg-base)', border: '1px solid var(--border-color)', color: 'white', fontSize: '1rem' }} 
          />
        </div>

        <div style={{ marginBottom: '24px' }}>
          <label style={{ display: 'block', marginBottom: '8px', fontSize: '0.9rem', fontWeight: 600 }}>URL del Logotipo</label>
          <input 
            type="url" 
            value={settings.logo_url || ''} 
            onChange={e => setSettings({...settings, logo_url: e.target.value})} 
            style={{ width: '100%', padding: '12px', borderRadius: '6px', background: 'var(--bg-base)', border: '1px solid var(--border-color)', color: 'white', fontSize: '1rem' }} 
          />
          {settings.logo_url && (
            <div style={{ marginTop: '16px' }}>
              <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginBottom: '8px' }}>Vista Previa:</p>
              <img src={settings.logo_url} alt="Logo Preview" style={{ width: '80px', height: '80px', borderRadius: '50%', objectFit: 'cover', border: '2px solid var(--primary)' }} />
            </div>
          )}
        </div>

        <div style={{ marginBottom: '32px' }}>
          <label style={{ display: 'block', marginBottom: '8px', fontSize: '0.9rem', fontWeight: 600 }}>Color de la Marca (Color Primario)</label>
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
            <input 
              type="color" 
              value={settings.primary_color || '#ff4757'} 
              onChange={e => setSettings({...settings, primary_color: e.target.value})} 
              style={{ width: '60px', height: '60px', padding: '0', border: 'none', borderRadius: '8px', cursor: 'pointer', background: 'transparent' }} 
            />
            <input 
              type="text" 
              value={settings.primary_color || ''} 
              onChange={e => setSettings({...settings, primary_color: e.target.value})} 
              style={{ flex: 1, padding: '12px', borderRadius: '6px', background: 'var(--bg-base)', border: '1px solid var(--border-color)', color: 'white', fontSize: '1rem' }} 
            />
          </div>
          <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', marginTop: '8px' }}>
            Este color reemplazará el tono principal (botones, iconos, luces) en toda la aplicación de los clientes.
          </p>
        </div>

        <label style={{ display: 'block', marginBottom: 24, fontWeight: 600 }}>
          Umbral de demora en el salón (minutos)
          <input
            name="service_delay_minutes" type="number" min={1} max={2147483647} step={1} required
            defaultValue={settings.service_delay_minutes}
            style={{ display: 'block', marginTop: 8, padding: '10px 12px', width: '8rem', borderRadius: 6,
              background: 'var(--bg-base)', border: '1px solid var(--border-color)', color: 'white' }}
          />
        </label>

        <fieldset style={{ margin: '0 0 24px', padding: '16px', border: '1px solid var(--border-color)', borderRadius: 8 }}>
          <legend>Configuración de reservas</legend>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 14 }}>
            {reservationMinutes.map(({ key, label, min, max }) => (
              <label key={key}>
                {label}
                <input type="number" min={min} max={max} step={1} required value={settings[key]}
                  onChange={event => setSettings({ ...settings, [key]: Number(event.target.value) })} style={reservationInputStyle} />
              </label>
            ))}
            <label>
              Zona horaria del restaurante
              <input type="text" required maxLength={100} placeholder="America/Bogota" value={settings.reservation_timezone}
                onChange={event => setSettings({ ...settings, reservation_timezone: event.target.value })} style={reservationInputStyle} />
            </label>
          </div>
        </fieldset>
        <button type="submit" className="btn-primary" disabled={saving} style={{ display: 'flex', alignItems: 'center', gap: '8px', width: '100%', justifyContent: 'center', padding: '14px' }}>
          <Save size={20} /> {saving ? 'Guardando...' : 'Guardar Ajustes Globales'}
        </button>

        {saved && <p role="status">Ajustes guardados correctamente.</p>}
      </form>

      {/* Danger Zone */}
      {isPlatformAdmin && <div style={{ marginTop: '40px', padding: '32px', border: '1px solid #ff4757', borderRadius: '8px', background: 'rgba(255, 71, 87, 0.05)', maxWidth: '600px' }}>
        <h3 style={{ color: '#ff4757', fontSize: '1.2rem', marginBottom: '8px', display: 'flex', alignItems: 'center', gap: 8 }}><AlertTriangle size={20}/> Reset operativo de plataforma</h3>
        <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem', marginBottom: '24px' }}>
          Afecta únicamente al restaurante seleccionado: <strong>{settings.name || 'restaurante actual'}</strong>. Elimina sesiones, pedidos, clientes, cuentas, asignaciones, llamados, notificaciones, reservas e historial operativo. Conserva menú, mesas, grupos, staff, ajustes y QR.
        </p>
        {resetResult && <p role="status" style={{ color: '#8ff2b2', marginBottom: 16 }}>{resetResult}</p>}
        <button 
          type="button"
          onClick={async () => {
            if (confirm(`Confirma el reset operativo de ${settings.name || 'este restaurante'}. Esta acción no se puede deshacer.`)) {
              setResetting(true); setResetResult(null);
              try {
                const res = await staffFetch('/api/reset-test-data', { method: 'POST' });
                const payload = await res.json().catch(() => ({}));
                if (res.ok) setResetResult(payload.message || 'Reset completado. Las mesas están disponibles y la estructura del restaurante se conservó.');
                else setResetResult(payload.error || 'No se pudo completar el reset. No se aplicaron cambios parciales.');
              } finally { setResetting(false); }
            }
          }}
          disabled={resetting}
          style={{ background: '#ff4757', color: 'white', border: 'none', padding: '12px 24px', borderRadius: '6px', cursor: resetting ? 'wait' : 'pointer', fontWeight: 'bold' }}
        >
          {resetting ? 'Restableciendo…' : 'Restablecer operación del restaurante'}
        </button>
      </div>}

    </div>
  );
}
