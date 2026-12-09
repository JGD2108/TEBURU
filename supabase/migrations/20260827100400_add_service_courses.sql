CREATE TABLE service_courses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id uuid NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  sort_order integer NOT NULL CHECK (sort_order >= 0),
  UNIQUE (restaurant_id, id),
  UNIQUE (restaurant_id, sort_order) DEFERRABLE INITIALLY DEFERRED
);

CREATE UNIQUE INDEX service_courses_restaurant_name ON service_courses (restaurant_id, lower(name));
ALTER TABLE service_courses ENABLE ROW LEVEL SECURITY;

-- The restaurant UUID also identifies its default course, even after reordering.
INSERT INTO service_courses (id, restaurant_id, name, sort_order)
SELECT id, id, 'General', 0 FROM restaurants;

CREATE FUNCTION provision_general_service_course() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO service_courses (id, restaurant_id, name, sort_order)
  VALUES (NEW.id, NEW.id, 'General', 0);
  RETURN NEW;
END;
$$;

CREATE TRIGGER restaurants_general_service_course
AFTER INSERT ON restaurants
FOR EACH ROW EXECUTE FUNCTION provision_general_service_course();

ALTER TABLE menu_items
  ADD COLUMN service_course_id uuid,
  ADD CONSTRAINT menu_item_service_course_restaurant
    FOREIGN KEY (restaurant_id, service_course_id) REFERENCES service_courses (restaurant_id, id);

ALTER TABLE order_items
  ADD COLUMN service_course_id uuid,
  ADD COLUMN service_course_order integer NOT NULL DEFAULT 0 CHECK (service_course_order >= 0);

UPDATE order_items oi SET service_course_id = oi.restaurant_id
FROM orders o JOIN sessions s ON s.id = o.session_id AND s.restaurant_id = o.restaurant_id
WHERE o.id = oi.order_id AND o.restaurant_id = oi.restaurant_id AND s.status = 'active';

ALTER TABLE orders
  ADD COLUMN delivery_mode text NOT NULL DEFAULT 'as_ready' CHECK (delivery_mode IN ('as_ready', 'by_course')),
  ADD COLUMN delivery_mode_locked boolean NOT NULL DEFAULT false;

UPDATE orders o SET delivery_mode_locked = true
WHERE o.status = 'delivered'
  OR EXISTS (
    SELECT 1 FROM order_items oi WHERE oi.order_id = o.id AND oi.restaurant_id = o.restaurant_id
      AND (oi.served_quantity > 0 OR oi.delivered_at IS NOT NULL)
  )
  OR EXISTS (
    SELECT 1 FROM order_events e WHERE e.order_id = o.id AND e.event_type IN ('order_delivered', 'item_delivered')
  );
