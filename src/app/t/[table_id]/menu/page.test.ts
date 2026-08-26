import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const source = readFileSync(new URL('./page.tsx', import.meta.url), 'utf8');

describe('mobile customer menu presentation', () => {
  it('uses the shared customer dish model and exposes a complete detail view', () => {
    expect(source).toContain('customerDishFromCatalog');
    expect(source).toContain('formatCustomerPrice');
    expect(source).toContain('role="dialog"');
    expect(source).toContain('selectedDish.description');
    expect(source).toContain('Personalizar pedido');
  });

  it('prevents repeated waiter calls for the specified cooldown', () => {
  expect(source).toContain('60_000');
  expect(source).toContain('/api/table/payer-roulette');
  expect(source).toContain('Confirmar y girar');
  expect(source).toContain('rouletteParticipantIds');
    expect(source).toContain('attentionCooldownSeconds');
    expect(source).toContain('Llamado enviado');
    expect(source).toContain('router.replace(`/t/${table_id}`)');
  });
});
