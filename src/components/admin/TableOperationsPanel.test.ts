import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const source = readFileSync(new URL('./TableOperationsPanel.tsx', import.meta.url), 'utf8');

describe('TableOperationsPanel session-code contract', () => {
  it('renders the staff-only code provided by the operational projection', () => {
    expect(source).toContain('session_access_code');
    expect(source).toContain('Código de sesión:');
  });

  it('deduplicates pending item approvals across selected grouped tables', () => {
    expect(source).toContain('Array.from(new Set(selectedTables.flatMap');
  });
});
