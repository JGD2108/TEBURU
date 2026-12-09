CREATE TABLE guest_session_pin_attempts (
  session_id UUID NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  origin_hash TEXT NOT NULL,
  window_started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  failures INTEGER NOT NULL DEFAULT 1 CHECK (failures > 0),
  PRIMARY KEY (session_id, origin_hash)
);

ALTER TABLE guest_session_pin_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON guest_session_pin_attempts FROM anon, authenticated;
