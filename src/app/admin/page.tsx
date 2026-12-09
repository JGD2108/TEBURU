"use client";

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { staffFetch } from '@/lib/api-client';
import { kitchenWorkflowEnabled } from '@/lib/features';
import { LogOut, LayoutDashboard, Settings, UtensilsCrossed, Users, Grid, ChefHat, BookOpen, Armchair, Globe2, CalendarClock } from 'lucide-react';

import MenuPanel from '@/components/admin/MenuPanel';
import StaffPanel from '@/components/admin/StaffPanel';
import SettingsPanel from '@/components/admin/SettingsPanel';
import TablesManagerPanel from '@/components/admin/TablesManagerPanel';
import OverviewPanel from '@/components/admin/OverviewPanel';
import WaiterPanel from '@/components/admin/WaiterPanel';
import HistoryPanel from '@/components/admin/HistoryPanel';
import KitchenPanel from '@/components/admin/KitchenPanel';
import TableOperationsPanel from '@/components/admin/TableOperationsPanel';
import DemoWorkspace from '@/components/DemoWorkspace';
import { isLocalDemo, type DemoRole } from '@/lib/demo';

export default function AdminDashboard() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [staffData, setStaffData] = useState<{ name: string, role: string, isPlatformAdmin: boolean, restaurantId: string } | null>(null);
  
  // Navigation State
  const [activeTab, setActiveTab] = useState('overview');

  useEffect(() => {
    async function verifyProtection() {
      if (isLocalDemo()) return;
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) { router.push('/admin/login'); return; }

      const response = await staffFetch('/api/staff/me');

      if (response.ok) {
        const { data: staff } = await response.json();
        setStaffData(staff as { name: string, role: string, isPlatformAdmin: boolean, restaurantId: string });
        // Set default tab based on role
        if (staff.role === 'waiter') setActiveTab('tables');
        if (staff.role === 'kitchen' && kitchenWorkflowEnabled) setActiveTab('kds');
      } else {
        await supabase.auth.signOut();
        router.replace('/admin/login?error=unauthorized');
        return;
      }

      setUserEmail(session.user.email ?? null);
      setLoading(false);
    }
    verifyProtection();
  }, [router]);

  const demoRole = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('demo') as DemoRole | null : null;
  if (isLocalDemo() && (demoRole === 'admin' || demoRole === 'waiter' || demoRole === 'kitchen')) return <DemoWorkspace role={demoRole} />;

  const handleLogout = async () => {
    window.localStorage.removeItem('teburu_restaurant_id');
    await supabase.auth.signOut();
    router.push('/admin/login');
  };

  if (loading) return <div className="screen-centered" style={{ background: 'var(--bg-base)' }}><p style={{ color: 'var(--text-muted)' }}>Verificando credenciales de seguridad...</p></div>;

  const roleName = staffData?.role === 'admin' ? 'Administrador' : staffData?.role === 'waiter' ? 'Mesero' : 'Cocina';

  const NavButton = ({ id, icon: Icon, label }: { id: string, icon: any, label: string }) => {
    const isActive = activeTab === id;
    return (
      <button 
        className="btn-secondary" 
        onClick={() => setActiveTab(id)}
        style={{ 
          textAlign: 'left', display: 'flex', gap: '12px', alignItems: 'center', 
          background: isActive ? 'rgba(255,71,87,0.1)' : 'transparent', 
          color: isActive ? 'var(--primary)' : 'var(--text-main)', 
          borderColor: isActive ? 'var(--primary)' : 'transparent',
          border: isActive ? '1px solid' : 'none'
        }}
      >
        <Icon size={18} /> {label}
      </button>
    );
  };

  return (
    <div style={{ display: 'flex', minHeight: '100vh', background: 'var(--bg-base)' }}>
      {/* Sidebar */}
      <aside style={{ width: '250px', background: 'var(--bg-surface)', borderRight: '1px solid var(--border-color)', padding: '24px', display: 'flex', flexDirection: 'column' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '40px' }}>
          <UtensilsCrossed size={28} color="var(--primary)" />
          <h2 style={{ fontSize: '1.2rem', fontWeight: 700 }}>Teburu OS</h2>
        </div>

        <nav style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {staffData?.isPlatformAdmin && <button className="btn-secondary" onClick={() => { window.localStorage.removeItem('teburu_restaurant_id'); router.push('/platform'); }} style={{ textAlign: 'left', display: 'flex', gap: '12px', alignItems: 'center', color: 'var(--primary)' }}><Globe2 size={18}/> Volver a plataforma</button>}
          {staffData?.role === 'admin' && (
            <>
              <NavButton id="overview" icon={LayoutDashboard} label="Resumen General" />
              <NavButton id="menu" icon={BookOpen} label="Menú y Platillos" />
              <NavButton id="staff" icon={Users} label="Gestión de Staff" />
              <NavButton id="admin_tables" icon={Armchair} label="Estructura de Mesas" />
              <NavButton id="tables" icon={Grid} label="Salón y Mesas" />
              <NavButton id="operations" icon={CalendarClock} label="Operación y Reservas" />
              <NavButton id="history" icon={BookOpen} label="Historial de Cajas" />
              {kitchenWorkflowEnabled && <NavButton id="kds" icon={ChefHat} label="Monitor Cocina (KDS)" />}
              <NavButton id="settings" icon={Settings} label="Ajustes Globales" />
            </>
          )}
          {staffData?.role === 'waiter' && <><NavButton id="tables" icon={Grid} label="Salón y Mesas" /><NavButton id="reservations" icon={CalendarClock} label="Reservas" /></>}
          {kitchenWorkflowEnabled && staffData?.role === 'kitchen' && <NavButton id="kds" icon={ChefHat} label="Comandas KDS" />}
        </nav>

        <div style={{ marginTop: 'auto' }}>
          <div style={{ marginBottom: '12px' }}>
            <p style={{ fontSize: '0.9rem', fontWeight: 600, color: 'var(--text-main)' }}>{staffData?.name}</p>
            <p style={{ fontSize: '0.8rem', color: 'var(--primary)' }}>Rol: {roleName}</p>
          </div>
          <button className="btn-secondary" onClick={handleLogout} style={{ width: '100%', display: 'flex', gap: '8px', justifyContent: 'center', alignItems: 'center' }}>
            <LogOut size={16} /> Cerrar Sesión
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main style={{ flex: 1, padding: '40px', overflowY: 'auto' }}>
        {staffData?.isPlatformAdmin && <div style={{ padding: '12px 16px', marginBottom: '24px', borderRadius: '10px', background: 'rgba(255,71,87,.1)', color: 'var(--primary)' }}>Modo soporte de plataforma: estás administrando el restaurante seleccionado.</div>}
        
        {/* Admin Views */}
        {staffData?.role === 'admin' && activeTab === 'overview' && <OverviewPanel />}
        {staffData?.role === 'admin' && activeTab === 'menu' && <MenuPanel canManageImports={staffData.role === 'admin'} />}
        {staffData?.role === 'admin' && activeTab === 'staff' && <StaffPanel />}
        {staffData?.role === 'admin' && activeTab === 'settings' && <SettingsPanel isPlatformAdmin={staffData.isPlatformAdmin} />}
        {staffData?.role === 'admin' && activeTab === 'admin_tables' && <TablesManagerPanel />}
        {staffData?.role === 'admin' && activeTab === 'tables' && <WaiterPanel role="admin" restaurantId={staffData.restaurantId} />}
        {staffData?.role === 'admin' && activeTab === 'operations' && <TableOperationsPanel />}
        {staffData?.role === 'admin' && activeTab === 'history' && <HistoryPanel />}
        {kitchenWorkflowEnabled && staffData?.role === 'admin' && activeTab === 'kds' && <KitchenPanel />}

        {/* Waiter View */}
        {staffData?.role === 'waiter' && activeTab === 'tables' && <WaiterPanel role="waiter" restaurantId={staffData.restaurantId} />}
        {staffData?.role === 'waiter' && activeTab === 'reservations' && <TableOperationsPanel reservationsOnly />}

        {/* Kitchen View */}
        {kitchenWorkflowEnabled && staffData?.role === 'kitchen' && activeTab === 'kds' && <KitchenPanel />}
        {!kitchenWorkflowEnabled && staffData?.role === 'kitchen' && <section className="glass-panel" style={{ maxWidth: '620px', padding: '32px' }}><h1 style={{ marginTop: 0 }}>Cocina temporalmente desactivada</h1><p style={{ color: 'var(--text-muted)' }}>El monitor de cocina y las estaciones están guardados para una próxima etapa de Teburu.</p></section>}

      </main>
    </div>
  );
}
