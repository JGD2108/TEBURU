import { projectServiceEligibility, type DeliveryMode, type ServiceEligibilityLine } from '@/lib/service-eligibility';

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
  active_orders: {
    order_id: string;
    delivery_mode: DeliveryMode;
    service_revision: string;
    items: (ServiceEligibilityLine & Pick<ReadyItemAlert, 'ready_at' | 'version' | 'item_name'>)[] | null;
  }[];
};

export function projectReadyAlerts(tables: SalonDeliveryTable[]) {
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
        if (action.kind === 'course') {
          ready_course_alerts.push({
            ...context, kind: action.kind, service_course_id: action.service_course_id,
            service_course_name: action.service_course_name, servable_quantity: action.quantity,
            lines: action.lines.map((target) => ({
              ...target, item_name: byId.get(target.order_item_id)!.item_name,
            })),
          });
        } else {
          const { order_item_id, service_course_id, service_course_name, item_name, ready_at, pending_quantity, version } = byId.get(action.order_item_id)!;
          ready_item_alerts.push({
            ...context, kind: action.kind, order_item_id, service_course_id, service_course_name, item_name, ready_at,
            pending_quantity, version, servable_quantity: action.quantity,
          });
        }
      }
    }
  }
  ready_item_alerts.sort((a, b) => (a.ready_at ?? '~').localeCompare(b.ready_at ?? '~') || a.table_number - b.table_number);
  return { ready_item_alerts, ready_course_alerts };
}
