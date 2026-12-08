ALTER TABLE orders ADD COLUMN service_revision bigint NOT NULL DEFAULT 0;

ALTER TABLE sessions
  ADD COLUMN pending_revision bigint NOT NULL DEFAULT 0,
  ADD COLUMN assignment_revision bigint NOT NULL DEFAULT 0;

ALTER TABLE order_items
  ADD COLUMN ready_quantity integer NOT NULL DEFAULT 0,
  ADD COLUMN served_quantity integer NOT NULL DEFAULT 0,
  ADD COLUMN cancelled_quantity integer NOT NULL DEFAULT 0,
  ADD COLUMN service_course_name text NOT NULL DEFAULT 'General';

-- Backfill quantities while retaining recorded timestamps, statuses and events.
UPDATE order_items oi
SET ready_quantity = CASE WHEN oi.kitchen_status <> 'cancelled' AND
    (oi.delivered_at IS NOT NULL OR oi.kitchen_status = 'ready') THEN oi.quantity ELSE 0 END,
    served_quantity = CASE WHEN oi.kitchen_status <> 'cancelled' AND
    (oi.delivered_at IS NOT NULL OR (o.status = 'delivered' AND oi.kitchen_status = 'ready')) THEN oi.quantity ELSE 0 END,
    cancelled_quantity = CASE WHEN oi.kitchen_status = 'cancelled' OR o.status = 'cancelled' THEN oi.quantity ELSE 0 END
FROM orders o
WHERE o.id = oi.order_id AND o.restaurant_id = oi.restaurant_id;

-- A cancelled historical order can predate item-level status synchronization.
UPDATE order_items
SET ready_quantity = 0, served_quantity = 0
WHERE cancelled_quantity = quantity;

ALTER TABLE order_items
  ADD COLUMN preparing_quantity integer GENERATED ALWAYS AS (quantity - cancelled_quantity - ready_quantity) STORED,
  ADD COLUMN servable_quantity integer GENERATED ALWAYS AS (ready_quantity - served_quantity) STORED,
  ADD COLUMN pending_quantity integer GENERATED ALWAYS AS (quantity - cancelled_quantity - served_quantity) STORED,
  ADD CONSTRAINT order_item_service_quantities CHECK (
    cancelled_quantity >= 0 AND served_quantity >= 0 AND served_quantity <= ready_quantity
    AND ready_quantity <= quantity - cancelled_quantity
  );

CREATE TABLE service_operation_receipts (
  restaurant_id uuid NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  session_id uuid NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  actor_user_id uuid NOT NULL,
  target_id uuid NOT NULL,
  operation_id uuid NOT NULL,
  action text NOT NULL,
  request jsonb NOT NULL,
  response jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (restaurant_id, session_id, actor_user_id, target_id, operation_id)
);
ALTER TABLE service_operation_receipts ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION bump_service_assignment_revision() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.waiter_id IS DISTINCT FROM OLD.waiter_id THEN
    NEW.assignment_revision := OLD.assignment_revision + 1;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER sessions_service_assignment_revision
BEFORE UPDATE OF waiter_id ON sessions
FOR EACH ROW EXECUTE FUNCTION bump_service_assignment_revision();

CREATE OR REPLACE FUNCTION sync_order_status_from_items() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  target_order_id uuid := COALESCE(NEW.order_id, OLD.order_id);
  target_restaurant_id uuid := COALESCE(NEW.restaurant_id, OLD.restaurant_id);
  target_status text;
  target_session_id uuid;
BEGIN
  SELECT CASE
    WHEN bool_and(cancelled_quantity = quantity) THEN 'cancelled'
    WHEN bool_and(pending_quantity = 0) THEN 'delivered'
    WHEN bool_and(preparing_quantity = 0) THEN 'ready'
    WHEN bool_or(kitchen_status IN ('preparing', 'ready')) THEN 'preparing'
    ELSE 'pending'
  END INTO target_status
  FROM order_items
  WHERE order_id = target_order_id AND restaurant_id = target_restaurant_id;

  UPDATE orders
  SET status = COALESCE(target_status, status), service_revision = service_revision + 1
  WHERE id = target_order_id AND restaurant_id = target_restaurant_id
  RETURNING session_id INTO target_session_id;

  IF TG_OP <> 'UPDATE' OR NEW.pending_quantity IS DISTINCT FROM OLD.pending_quantity THEN
    UPDATE sessions SET pending_revision = pending_revision + 1
    WHERE id = target_session_id AND restaurant_id = target_restaurant_id;
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER order_items_sync_order_status ON order_items;

CREATE TRIGGER order_items_sync_order_status
AFTER INSERT OR UPDATE OF kitchen_status, quantity, ready_quantity, served_quantity, cancelled_quantity OR DELETE
ON order_items
FOR EACH ROW EXECUTE FUNCTION sync_order_status_from_items();
