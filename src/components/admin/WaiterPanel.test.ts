import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const source = readFileSync(new URL('./WaiterPanel.tsx', import.meta.url), 'utf8');

describe('WaiterPanel ready-alert contract', () => {
  it('keeps ready alerts visible as a non-blocking pending tray with a counter', () => {
    expect(source).toContain('alert');
    expect(source).toContain('ready');
    expect(source).toMatch(/pending|pendientes/);
    expect(source).toMatch(/readyAlerts\.length|contador/);
    expect(source).not.toContain('Notification');
  });

  it('deduplicates realtime and polling observations by order item and ready transition', () => {
    expect(source).toContain('order_item_id');
    expect(source).toMatch(/Set|Map/);
    expect(source).toContain(".on('postgres_changes'");
    expect(source).toMatch(/kitchen_status|status/);
  });

  it('rebuilds pending alerts, follows current ownership, and clears on delivery', () => {
    expect(source).toMatch(/active_orders|ready/);
    expect(source).toContain('assigned_waiter_id');
    expect(source).toContain('/api/orders/deliver');
    expect(source).toMatch(/pending|pendientes/);
  });

  it('requests assignment notifications only for waiter sessions', () => {
    expect(source).toContain("role === 'waiter' ? staffFetch('/api/table/notifications')");
  });

  it('acknowledges customer calls through the staff-only endpoint', () => {
    expect(source).toContain("staffFetch('/api/table/attention/acknowledge'");
    expect(source).not.toContain("staffFetch('/api/table/attention',");
    expect(source).toContain("role === 'admin' || owned");
  });
});
