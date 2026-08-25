import { describe, expect, it } from 'vitest';
import fs from 'node:fs';

const read = (path: string) => fs.readFileSync(path, 'utf8');

describe('operational consistency contracts', () => {
  it('keeps the overview metrics-only and delegates detail to operations', () => {
    const source = read('src/components/admin/OverviewPanel.tsx');
    expect(source).toContain('Gestiona el detalle en Operación y Reservas');
    expect(source).not.toContain('active_orders.map');
    expect(source).not.toContain('reservations.map');
  });

  it('exposes reservation creation and reservation management from the operations panel', () => {
    const source = read('src/components/admin/TableOperationsPanel.tsx');
    expect(source).toContain('Crear reserva');
    expect(source).toContain('/api/admin/reservations');
  });
});
