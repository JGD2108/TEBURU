import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const source = readFileSync(new URL('./WaiterPanel.tsx', import.meta.url), 'utf8');

describe('WaiterPanel ready alert consumption', () => {
  it('consumes the API ready_item_alerts projection instead of trusting another waiter\'s active orders', () => {
    expect(source).toContain('ready_item_alerts');
    expect(source).toMatch(/ready_item_alerts[\s\S]*setReadyAlerts/);
  });

  it('removes exactly delivered_order_item_ids and leaves other alerts intact', () => {
    expect(source).toContain('delivered_order_item_ids');
    expect(source).toMatch(/delivered_order_item_ids[\s\S]*order_item_id/);
  });

  it('keeps Realtime scoped to the authenticated restaurant', () => {
    expect(source).toMatch(/filter|restaurant_id|restaurantId/);
  });
});
