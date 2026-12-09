import type { PoolClient } from 'pg';
import type { ServiceItem } from '@/lib/deliveries';
import { projectServiceEligibility, type DeliveryMode, type ServiceEligibilityLine } from '@/lib/service-eligibility';

export const defaultServiceDelayMinutes = 5;
const minuteMs = 60000;

type WaitClock = { elapsed_ms: number; started_at_ms: number | null };
type Batch = WaitClock & {
  quantity: number;
  stage: 'ready' | 'preparing' | 'served';
  delivery_event_id?: string;
};
export type OrderServiceWaits = { items: Record<string, Batch[]>; courses: Record<string, WaitClock> };
type LockedLine = ServiceItem & ServiceEligibilityLine;
type WaitChange = { item: ServiceItem; deliveryEventId?: string; correctedDeliveryEventId?: string };

function waitAt(clock: WaitClock, now: number) {
  return clock.elapsed_ms + (clock.started_at_ms === null ? 0 : Math.max(0, now - clock.started_at_ms));
}

function setRunning(clock: WaitClock, running: boolean, now: number) {
  if (running && clock.started_at_ms === null) clock.started_at_ms = now;
  if (!running && clock.started_at_ms !== null) {
    clock.elapsed_ms = waitAt(clock, now);
    clock.started_at_ms = null;
  }
}

export function projectServiceWait(
  waits: OrderServiceWaits | null | undefined,
  target: { kind: 'item'; order_item_id: string } | { kind: 'course'; service_course_id: string },
  now: number,
  delayMinutes: number,
) {
  const course = target.kind === 'course' ? waits?.courses[target.service_course_id] : undefined;
  const wait_ms = target.kind === 'course'
    ? (course ? waitAt(course, now) : 0)
    : (waits?.items[target.order_item_id] ?? []).reduce(
      (longest, batch) => batch.stage === 'ready' ? Math.max(longest, waitAt(batch, now)) : longest,
      0,
    );
  return { wait_ms, is_delayed: wait_ms >= delayMinutes * minuteMs };
}

function newlyReady(quantity: number): Batch {
  return { quantity, stage: 'ready', elapsed_ms: 0, started_at_ms: null };
}

/** Take part of the longest-waiting batches, breaking ties by their stored order. */
function takeBatches(batches: Batch[], quantity: number, matches: (batch: Batch) => boolean, now: number) {
  const selected: Batch[] = [];
  const candidates = batches.filter(matches).sort((a, b) => waitAt(b, now) - waitAt(a, now));
  let remaining = quantity;
  for (const batch of candidates) {
    if (remaining === 0) break;
    const taken = Math.min(remaining, batch.quantity);
    batch.quantity -= taken;
    remaining -= taken;
    selected.push({ ...batch, quantity: taken, elapsed_ms: waitAt(batch, now), started_at_ms: null });
  }
  return { selected, remaining };
}

function moveItemBatches(batches: Batch[], before: ServiceItem, change: WaitChange, now: number) {
  const { item, deliveryEventId, correctedDeliveryEventId } = change;
  const readyDelta = item.ready_quantity - before.ready_quantity;
  if (deliveryEventId) {
    const { selected } = takeBatches(batches, item.served_quantity - before.served_quantity, (batch) => batch.stage === 'ready', now);
    batches.push(...selected.map((batch): Batch => ({ ...batch, stage: 'served', delivery_event_id: deliveryEventId })));
  } else if (correctedDeliveryEventId) {
    const { selected, remaining } = takeBatches(batches, before.served_quantity - item.served_quantity,
      (batch) => batch.stage === 'served' && batch.delivery_event_id === correctedDeliveryEventId, now);
    batches.push(...selected.map((batch) => ({ ...newlyReady(batch.quantity), elapsed_ms: batch.elapsed_ms })));
    // Deliveries recorded before the wait clock have no observed wait to restore.
    if (remaining) batches.push(newlyReady(remaining));
  } else if (item.cancelled_quantity > before.cancelled_quantity) {
    const trackedPreparing = batches.reduce((total, batch) => batch.stage === 'preparing' ? total + batch.quantity : total, 0);
    const neverReady = before.preparing_quantity - trackedPreparing;
    const removedFromPreparation = before.preparing_quantity - item.preparing_quantity;
    takeBatches(batches, Math.max(0, removedFromPreparation - neverReady), (batch) => batch.stage === 'preparing', now);
    takeBatches(batches, -readyDelta, (batch) => batch.stage === 'ready', now);
  } else if (readyDelta < 0) {
    const { selected } = takeBatches(batches, -readyDelta, (batch) => batch.stage === 'ready', now);
    batches.push(...selected.map((batch): Batch => ({ ...batch, stage: 'preparing' })));
  } else if (readyDelta > 0) {
    const { selected, remaining } = takeBatches(batches, readyDelta, (batch) => batch.stage === 'preparing', now);
    batches.push(...selected.map((batch): Batch => ({ ...batch, stage: 'ready' })));
    if (remaining) batches.push(newlyReady(remaining));
  }
  return batches.filter((batch) => batch.quantity > 0);
}

function updateEligibility(waits: OrderServiceWaits, mode: DeliveryMode, lines: readonly ServiceEligibilityLine[], now: number) {
  const actions = projectServiceEligibility(mode, lines);
  const eligibleItems = new Set(actions.flatMap((action) => action.kind === 'item'
    ? [action.order_item_id] : action.lines.map((line) => line.order_item_id)));
  const eligibleCourse = actions.find((action) => action.kind === 'course')?.service_course_id;

  for (const [id, batches] of Object.entries(waits.items)) {
    for (const batch of batches) setRunning(batch, batch.stage === 'ready' && eligibleItems.has(id), now);
  }
  if (eligibleCourse) waits.courses[eligibleCourse] ??= { elapsed_ms: 0, started_at_ms: null };
  for (const [id, course] of Object.entries(waits.courses)) setRunning(course, id === eligibleCourse, now);
}

/** Apply one complete service action to the locked order and persist it in the caller's transaction. */
export async function saveServiceWaits(
  client: PoolClient,
  orderId: string,
  saved: OrderServiceWaits | null,
  mode: DeliveryMode,
  lines: readonly LockedLine[],
  changes: readonly WaitChange[],
  occurredAt: Date,
) {
  const now = occurredAt.getTime();
  const waits: OrderServiceWaits = saved ?? {
    items: Object.fromEntries(lines.filter((line) => line.servable_quantity > 0)
      .map((line) => [line.id, [newlyReady(line.servable_quantity)]])),
    courses: {},
  };
  const byItem = new Map(changes.map((change) => [change.item.id, change]));
  const finalLines = lines.map((line) => {
    const change = byItem.get(line.id);
    if (!change) return line;
    const batches = moveItemBatches(waits.items[line.id] ?? [], line, change, now);
    if (batches.length) waits.items[line.id] = batches;
    else delete waits.items[line.id];
    return { ...line, ...change.item };
  });

  updateEligibility(waits, mode, finalLines, now);
  await client.query(
    `INSERT INTO order_service_waits (order_id, state) VALUES ($1, $2::jsonb)
     ON CONFLICT (order_id) DO UPDATE SET state = EXCLUDED.state`,
    [orderId, JSON.stringify(waits)],
  );
}
