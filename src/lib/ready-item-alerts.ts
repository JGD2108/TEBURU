import { projectServiceEligibility, type DeliveryMode, type ServiceEligibilityLine } from '@/lib/service-eligibility';
import { defaultServiceDelayMinutes, projectServiceWait, type OrderServiceWaits } from '@/lib/service-waits';

type DeliveryAlertTarget = {
  session_id: string;
  order_id: string;
  table_number: number;
  waiter_id: string | null;
  service_course_id: string;
  service_course_name: string;
  servable_quantity: number;
  assignment_revision: string;
  service_revision: string;
  wait_ms: number;
  is_delayed: boolean;
};

export type ReadyItemAlert = DeliveryAlertTarget & {
  kind: 'item';
  order_item_id: string;
  item_name: string;
  ready_at: string | null;
  pending_quantity: number;
  version: number;
};

export type ReadyCourseAlert = DeliveryAlertTarget & {
  kind: 'course';
  lines: { order_item_id: string; item_name: string; quantity: number }[];
};

export type DeliveryAlert = ReadyItemAlert | ReadyCourseAlert;

export type SalonDeliveryTable = {
  current_session_id: string | null;
  assignment_revision: string | null;
  table_number: number;
  session_waiter_id: string | null;
  can_manage_delivery: boolean;
  service_delay_minutes?: number | null;
  active_orders: {
    order_id: string;
    delivery_mode: DeliveryMode;
    service_revision: string;
    waits?: OrderServiceWaits | null;
    items: (ServiceEligibilityLine & Pick<ReadyItemAlert, 'ready_at' | 'version' | 'item_name'>)[] | null;
  }[];
};

export function byLongestServiceWait(a: DeliveryAlert, b: DeliveryAlert) {
  return b.wait_ms - a.wait_ms || a.table_number - b.table_number;
}

export function projectReadyAlerts(tables: SalonDeliveryTable[], observedAt: Date) {
  const ready_item_alerts: ReadyItemAlert[] = [];
  const ready_course_alerts: ReadyCourseAlert[] = [];
  const seenSessions = new Set<string>();

  for (const table of tables) {
    const { current_session_id, assignment_revision, table_number, session_waiter_id, active_orders } = table;
    if (!table.can_manage_delivery || !current_session_id || assignment_revision === null || seenSessions.has(current_session_id)) continue;
    seenSessions.add(current_session_id);
    for (const order of active_orders) {
      const lines = order.items ?? [];
      const byId = new Map(lines.map((line) => [line.order_item_id, line]));
      const context = {
        session_id: current_session_id, assignment_revision, table_number, waiter_id: session_waiter_id,
        order_id: order.order_id, service_revision: order.service_revision,
      };
      for (const action of projectServiceEligibility(order.delivery_mode, lines)) {
        const wait = projectServiceWait(order.waits, action, observedAt.getTime(), table.service_delay_minutes ?? defaultServiceDelayMinutes);
        if (action.kind === 'course') {
          ready_course_alerts.push({
            ...context, ...wait, kind: action.kind, service_course_id: action.service_course_id,
            service_course_name: action.service_course_name, servable_quantity: action.quantity,
            lines: action.lines.map((target) => ({
              ...target, item_name: byId.get(target.order_item_id)!.item_name,
            })),
          });
        } else {
          const { order_item_id, service_course_id, service_course_name, item_name, ready_at, pending_quantity, version } = byId.get(action.order_item_id)!;
          ready_item_alerts.push({
            ...context, ...wait, kind: action.kind, order_item_id, service_course_id, service_course_name, item_name, ready_at,
            pending_quantity, version, servable_quantity: action.quantity,
          });
        }
      }
    }
  }
  ready_item_alerts.sort(byLongestServiceWait);
  ready_course_alerts.sort(byLongestServiceWait);
  return { ready_item_alerts, ready_course_alerts };
}
