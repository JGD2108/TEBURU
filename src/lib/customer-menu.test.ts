import { describe, expect, it } from 'vitest';
import { customerDishFromCatalog, formatCustomerPrice } from './customer-menu';

describe('customer menu presentation', () => {
  it('preserves published dish information for customer cards', () => {
    expect(customerDishFromCatalog({ id: 'dish-1', name: 'Arepa', description: 'Maíz y queso', price: '9.5', image_url: 'https://image.test/arepa.jpg', modifiable_ingredients: 'cebolla, queso', category: { name: 'Recomendados' } }))
      .toEqual({ id: 'dish-1', name: 'Arepa', description: 'Maíz y queso', price: 9.5, imageUrl: 'https://image.test/arepa.jpg', ingredients: ['cebolla', 'queso'], category: 'Recomendados', isFeatured: true });
  });

  it('keeps identity and addable price stable when optional catalog fields are missing', () => {
    expect(customerDishFromCatalog({ id: 'dish-2', name: '  Sopa  ', price: 7, description: ' ', image_url: null, category: null }))
      .toMatchObject({ id: 'dish-2', name: 'Sopa', description: null, imageUrl: null, price: 7, category: 'Menú' });
    expect(formatCustomerPrice(7)).toBe('$7.00');
  });
});
