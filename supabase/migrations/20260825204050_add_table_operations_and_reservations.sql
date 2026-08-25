-- Operational table lifecycle: reservations, staff notifications and an
-- append-only audit trail. Existing table/session status values remain valid.
CREATE TABLE table_reservations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  customer_name TEXT NOT NULL CHECK (char_length(btrim(customer_name)) > 0),
  customer_contact TEXT,
  party_size INTEGER NOT NULL CHECK (party_size > 0 AND party_size <= 100),
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'confirmed'
    CHECK (status IN ('pending', 'confirmed', 'cancelled', 'completed')),
  notes TEXT,
  created_by UUID REFERENCES staff(user_id) ON DELETE SET NULL,
  cancelled_by UUID REFERENCES staff(user_id) ON DELETE SET NULL,
  cancelled_at TIMESTAMPTZ,
  cancellation_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at),
  CHECK ((status <> 'cancelled') OR cancelled_at IS NOT NULL)
);

CREATE TABLE reservation_tables (
  reservation_id UUID NOT NULL REFERENCES table_reservations(id) ON DELETE CASCADE,
  table_id UUID NOT NULL REFERENCES tables(id) ON DELETE RESTRICT,
  PRIMARY KEY (reservation_id, table_id)
);

CREATE TABLE table_operation_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  actor_staff_id UUID REFERENCES staff(user_id) ON DELETE SET NULL,
  operation TEXT NOT NULL CHECK (operation IN (
    'assign', 'reassign', 'unassign', 'open', 'qr_open', 'code_regenerated',
    'reservation_created', 'reservation_updated', 'reservation_cancelled',
    'close', 'force_close', 'bulk'
  )),
  result TEXT NOT NULL DEFAULT 'success' CHECK (result IN ('success', 'rejected')),
  table_ids UUID[] NOT NULL DEFAULT '{}',
  session_id UUID REFERENCES sessions(id) ON DELETE SET NULL,
  reservation_id UUID REFERENCES table_reservations(id) ON DELETE SET NULL,
  previous_state JSONB NOT NULL DEFAULT '{}'::jsonb,
  next_state JSONB NOT NULL DEFAULT '{}'::jsonb,
  reason TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE table_assignment_notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  recipient_staff_id UUID NOT NULL REFERENCES staff(user_id) ON DELETE CASCADE,
  actor_staff_id UUID REFERENCES staff(user_id) ON DELETE SET NULL,
  table_ids UUID[] NOT NULL,
  session_id UUID REFERENCES sessions(id) ON DELETE SET NULL,
  kind TEXT NOT NULL CHECK (kind IN ('assigned', 'unassigned', 'reassigned')),
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Reads are scoped through server APIs; RLS is defence in depth for the
-- exposed public schema. No broad authenticated policy is intentionally added.
ALTER TABLE table_reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE reservation_tables ENABLE ROW LEVEL SECURITY;
ALTER TABLE table_operation_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE table_assignment_notifications ENABLE ROW LEVEL SECURITY;

CREATE INDEX table_reservations_restaurant_window_idx
  ON table_reservations (restaurant_id, starts_at, ends_at)
  WHERE status IN ('pending', 'confirmed');
CREATE INDEX reservation_tables_table_reservation_idx ON reservation_tables (table_id, reservation_id);
CREATE INDEX table_operation_events_restaurant_created_idx
  ON table_operation_events (restaurant_id, created_at DESC);
CREATE INDEX table_operation_events_session_idx ON table_operation_events (session_id, created_at DESC)
  WHERE session_id IS NOT NULL;
CREATE INDEX table_assignment_notifications_recipient_idx
  ON table_assignment_notifications (restaurant_id, recipient_staff_id, created_at DESC)
  WHERE read_at IS NULL;

-- The browser no longer has a functional PIN-attempt throttle: attempts are
-- deliberately unlimited. Retain the legacy table for backwards-compatible
-- cleanup jobs and historical diagnostics.
