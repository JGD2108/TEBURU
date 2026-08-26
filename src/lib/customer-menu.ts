export type CustomerDish = {
  id: string;
  name: string;
  description: string | null;
  price: number;
  category: string;
  imageUrl: string | null;
  ingredients: string[];
  isFeatured: boolean;
};

type CatalogItem = {
  id?: unknown;
  name?: unknown;
  description?: unknown;
  price?: unknown;
  image_url?: unknown;
  modifiable_ingredients?: unknown;
  category?: { name?: unknown } | null;
};

function optionalText(value: unknown) {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

export function customerDishFromCatalog(item: CatalogItem): CustomerDish {
  const name = optionalText(item.name) ?? 'Plato disponible';
  const category = optionalText(item.category?.name) ?? 'Menú';
  const price = Number(item.price);
  const ingredients = typeof item.modifiable_ingredients === 'string'
    ? item.modifiable_ingredients.split(',').map((ingredient) => ingredient.trim()).filter(Boolean)
    : [];

  return {
    id: typeof item.id === 'string' ? item.id : '',
    name,
    description: optionalText(item.description),
    price: Number.isFinite(price) && price >= 0 ? price : 0,
    category,
    imageUrl: optionalText(item.image_url),
    ingredients,
    isFeatured: category === 'Recomendados',
  };
}

export function formatCustomerPrice(price: number) {
  return `$${price.toFixed(2)}`;
}
