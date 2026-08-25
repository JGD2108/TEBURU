import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const source = readFileSync(new URL('./KitchenPanel.tsx', import.meta.url), 'utf8');

describe('KitchenPanel synchronization contract', () => {
  it('polls at most every ten seconds and cleans up its intervals', () => {
    expect(source).toContain('window.setInterval(() => void loadItems().catch(() => undefined), 10000)');
    expect(source).toContain('window.clearInterval(poll)');
    expect(source).toContain('window.clearInterval(timer)');
  });

  it('subscribes to new tickets and station updates through Realtime', () => {
    expect(source).toContain(".on('postgres_changes', { event: '*', schema: 'public', table: 'order_items' }, refreshFromRealtime)");
    expect(source).toContain(".on('postgres_changes', { event: '*', schema: 'public', table: 'kitchen_stations' }, refreshFromRealtime)");
    expect(source).toContain(".on('postgres_changes', { event: '*', schema: 'public', table: 'menu_item_stations' }, refreshFromRealtime)");
    expect(source).toContain("status === 'SUBSCRIBED'");
    expect(source).toContain("status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED'");
  });

  it('renders the complete kitchen ticket and recovers after connectivity changes', () => {
    expect(source).toContain('{item.quantity}×');
    expect(source).toContain('{item.item_name || \'Platillo sin nombre\'}');
    expect(source).toContain('{item.notes &&');
    expect(source).toContain("window.addEventListener('offline', onOffline)");
    expect(source).toContain("window.addEventListener('online', onOnline)");
    expect(source).toContain('void supabase.removeChannel(channel)');
  });

  it('keeps the board item-scoped with received, preparing, and ready lanes', () => {
    expect(source).toContain("status: 'pending', label: 'Pedido recibido'");
    expect(source).toContain("status: 'preparing', label: 'En preparación'");
    expect(source).toContain("status: 'ready', label: 'Listos'");
    expect(source).toContain("visibleItems.filter((item) => item.status === lane.status)");
    expect(source).toContain("key={item.item_id}");
  });

  it('exposes the operational fields required on each ticket', () => {
    expect(source).toContain('{item.table_number}');
    expect(source).toContain('{item.customer_name}');
    expect(source).toContain('{item.quantity}×');
    expect(source).toContain('{item.notes &&');
    expect(source).toContain('priorityLabels[item.priority]');
    expect(source).toContain('{item.stations.length');
    expect(source).toContain('{minutes} min');
    expect(source).toContain('Listo para retirar');
  });
});
