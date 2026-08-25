import { useCallback, useEffect, useState } from 'react';
import { staffFetch } from '@/lib/api-client';
import { RefreshCw } from 'lucide-react';

type Metrics = { tables_total: number; tables_occupied: number; active_orders: number; attention_tables: number; active_waiters: number };

export default function OverviewPanel() {
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await staffFetch('/api/admin/overview');
      if (response.ok) setMetrics((await response.json()).metrics ?? null);
    } finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); const timer = window.setInterval(() => void load(), 15000); return () => window.clearInterval(timer); }, [load]);
  if (loading && !metrics) return <div>Cargando métricas...</div>;
  const cards = [
    ['Ocupación actual', `${metrics?.tables_occupied ?? 0} / ${metrics?.tables_total ?? 0}`, 'Mesas ocupadas'],
    ['Pedidos activos', metrics?.active_orders ?? 0, 'En preparación o pendientes'],
    ['Mesas con atención', metrics?.attention_tables ?? 0, 'Llamados activos'],
    ['Meseros activos', metrics?.active_waiters ?? 0, 'Personal disponible'],
  ];
  return <div className="animate-fade-up"><header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'end', marginBottom: 32 }}><div><p className="eyebrow">Indicadores</p><h2 style={{ fontSize: '2rem', margin: 0 }}>Resumen General</h2><p style={{ color: 'var(--text-muted)' }}>Vista rápida del restaurante. Gestiona el detalle en Operación y Reservas.</p></div><button className="btn-secondary" onClick={() => void load()}><RefreshCw size={17}/> Actualizar</button></header><div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(190px,1fr))', gap: 18 }}>{cards.map(([label, value, detail]) => <article key={String(label)} className="glass-panel" style={{ padding: 24, borderLeft: '4px solid var(--primary)' }}><p style={{ color: 'var(--text-muted)', margin: 0 }}>{label}</p><strong style={{ display: 'block', fontSize: '2.2rem', margin: '10px 0 5px' }}>{value}</strong><small style={{ color: 'var(--text-muted)' }}>{detail}</small></article>)}</div></div>;
}
