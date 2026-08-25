ALTER TABLE restaurant_settings
  ADD COLUMN IF NOT EXISTS reservation_early_open_minutes INTEGER NOT NULL DEFAULT 15 CHECK (reservation_early_open_minutes BETWEEN 0 AND 180),
  ADD COLUMN IF NOT EXISTS reservation_no_show_minutes INTEGER NOT NULL DEFAULT 30 CHECK (reservation_no_show_minutes BETWEEN 1 AND 360);

ALTER TABLE table_reservations
  DROP CONSTRAINT IF EXISTS table_reservations_status_check;
ALTER TABLE table_reservations
  ADD CONSTRAINT table_reservations_status_check CHECK (status IN ('pending', 'confirmed', 'arrived', 'cancelled', 'completed', 'no_show'));
ALTER TABLE table_reservations
  ADD COLUMN IF NOT EXISTS access_code VARCHAR(12),
  ADD COLUMN IF NOT EXISTS arrived_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS no_show_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS released_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS warning_acknowledged_at TIMESTAMPTZ;

-- Existing reservations predate the richer lifecycle. They remain usable as
-- confirmed reservations and receive deterministic, unique access codes.
UPDATE table_reservations SET status = 'confirmed' WHERE status = 'pending';
WITH missing_codes AS (
  SELECT id, row_number() OVER (ORDER BY created_at, id) AS sequence
  FROM table_reservations WHERE access_code IS NULL
)
UPDATE table_reservations r
SET access_code = 'R' || lpad(missing_codes.sequence::text, 11, '0')
FROM missing_codes WHERE r.id = missing_codes.id;

CREATE UNIQUE INDEX IF NOT EXISTS table_reservations_access_code_unique ON table_reservations (access_code) WHERE access_code IS NOT NULL;
CREATE INDEX IF NOT EXISTS table_reservations_active_window_idx ON table_reservations (restaurant_id, status, starts_at, ends_at);

-- A warning is durable and emitted once per reservation/window conflict. This
-- lets polling clients reconnect without losing operational warnings.
CREATE TABLE IF NOT EXISTS table_reservation_warnings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  reservation_id UUID NOT NULL REFERENCES table_reservations(id) ON DELETE CASCADE,
  table_ids UUID[] NOT NULL DEFAULT '{}',
  kind TEXT NOT NULL CHECK (kind IN ('occupied_at_window')),
  acknowledged_at TIMESTAMPTZ,
  acknowledged_by UUID REFERENCES staff(user_id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (reservation_id, kind)
);
ALTER TABLE table_reservation_warnings ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS table_reservation_warnings_restaurant_created_idx
  ON table_reservation_warnings (restaurant_id, created_at DESC);

ALTER TABLE table_operation_events DROP CONSTRAINT IF EXISTS table_operation_events_operation_check;
ALTER TABLE table_operation_events ADD CONSTRAINT table_operation_events_operation_check CHECK (operation IN (
  'assign', 'reassign', 'unassign', 'open', 'qr_open', 'code_regenerated',
  'reservation_created', 'reservation_updated', 'reservation_cancelled', 'reservation_arrived',
  'reservation_no_show', 'reservation_warning', 'close', 'force_close', 'bulk', 'reset'
));
