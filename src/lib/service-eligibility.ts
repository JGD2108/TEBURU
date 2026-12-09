export type DeliveryMode = 'as_ready' | 'by_course';

export type ServiceEligibilityLine = {
  order_item_id: string;
  service_course_id: string;
  service_course_name: string;
  service_course_order: number;
  servable_quantity: number;
  pending_quantity: number;
};

type ReadyLine = { order_item_id: string; quantity: number };

export type ServiceDeliveryAction =
  | { kind: 'item'; order_item_id: string; quantity: number }
  | { kind: 'course'; service_course_id: string; service_course_name: string; quantity: number; lines: ReadyLine[] };

export function projectServiceEligibility(mode: DeliveryMode, lines: readonly ServiceEligibilityLine[]): ServiceDeliveryAction[] {
  const pending = lines.filter((line) => line.pending_quantity > 0);
  if (!pending.length) return [];

  const first = pending.reduce((earliest, line) => line.service_course_order < earliest.service_course_order ? line : earliest);
  const enabled = pending.filter((line) => line.service_course_id === first.service_course_id);

  if (mode === 'as_ready') return enabled.flatMap((line) => line.servable_quantity > 0 ? [{
    kind: 'item' as const, order_item_id: line.order_item_id, quantity: line.servable_quantity,
  }] : []);
  if (enabled.some((line) => line.servable_quantity < line.pending_quantity)) return [];
  return [{
    kind: 'course',
    service_course_id: first.service_course_id,
    service_course_name: first.service_course_name,
    quantity: enabled.reduce((total, line) => total + line.pending_quantity, 0),
    lines: enabled.map((line) => ({ order_item_id: line.order_item_id, quantity: line.pending_quantity })),
  }];
}
