import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const migration = readFileSync(new URL('../supabase/migrations/20260825193741_harden_kitchen_realtime_tenant_isolation.sql', import.meta.url), 'utf8');

describe('Supabase Realtime tenant isolation migration contract', () => {
  it('scopes browser-visible realtime rows by the authenticated staff restaurant', () => {
    const policy = migration.match(/CREATE POLICY kitchen_realtime_items[\s\S]*?\);/)?.[0] ?? '';
    expect(policy).toContain('restaurant_id');
    expect(policy).toMatch(/staff|auth\.uid\(\)/);
  });
});
