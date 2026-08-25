/** Inputs accepted from a table order request before menu data is snapshotted. */
export type OrderItemInput = {
  menu_item_id: string;
  qty: number;
  notes: string;
};

const maxOrderItems = 30;
const maxQuantity = 20;
const maxNotesLength = 500;

export function parseOrderItems(value: unknown): OrderItemInput[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > maxOrderItems) return null;

  const items: OrderItemInput[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') return null;
    const candidate = item as { menu_item_id?: unknown; qty?: unknown; notes?: unknown };
    if (typeof candidate.menu_item_id !== 'string' || typeof candidate.qty !== 'number' ||
        !Number.isInteger(candidate.qty) || candidate.qty < 1 || candidate.qty > maxQuantity) {
      return null;
    }
    items.push({
      menu_item_id: candidate.menu_item_id,
      qty: candidate.qty,
      notes: typeof candidate.notes === 'string' ? candidate.notes.slice(0, maxNotesLength) : '',
    });
  }
  return items;
}
