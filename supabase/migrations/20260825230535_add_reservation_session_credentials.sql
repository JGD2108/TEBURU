-- Reservation access codes authenticate a reservation only. A session has a
-- separate, revocable credential; only its digest is retained for newly
-- created sessions. `sessions.code` remains during the rollout so existing
-- active sessions continue to work, but it is not used for reservation opens.
-- `digest()` and `gen_random_uuid()` are provided by pgcrypto. Ensure the
-- extension exists before the legacy-session backfill and attempt ledger.
CREATE EXTENSION IF NOT EXISTS pgcrypto;
-- Supabase commonly installs pgcrypto under `extensions`, while local
-- PostgreSQL installations may use `public`.
SET LOCAL search_path TO public, extensions;

ALTER TABLE sessions
  ADD COLUMN IF NOT EXISTS session_credential_hash TEXT,
  ADD COLUMN IF NOT EXISTS session_credential_issued_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS session_credential_revoked_at TIMESTAMPTZ;

UPDATE sessions
SET session_credential_hash = encode(digest(code, 'sha256'), 'hex'),
    session_credential_issued_at = COALESCE(session_credential_issued_at, started_at)
WHERE status IN ('active', 'paying')
  AND session_credential_hash IS NULL
  AND code IS NOT NULL;

CREATE INDEX IF NOT EXISTS sessions_active_credential_hash_idx
  ON sessions (restaurant_id, session_credential_hash)
  WHERE status IN ('active', 'paying') AND session_credential_revoked_at IS NULL;

-- Aggregate invalid public attempts by a privacy-preserving client fingerprint.
-- There is deliberately no raw IP or submitted credential in this audit table.
CREATE TABLE IF NOT EXISTS table_access_attempts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id UUID REFERENCES restaurants(id) ON DELETE CASCADE,
  table_id UUID REFERENCES tables(id) ON DELETE CASCADE,
  attempt_kind TEXT NOT NULL CHECK (attempt_kind IN ('reservation_open', 'session_join')),
  client_fingerprint_hash TEXT NOT NULL,
  window_started_at TIMESTAMPTZ NOT NULL,
  attempt_count INTEGER NOT NULL DEFAULT 1 CHECK (attempt_count > 0),
  last_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE NULLS NOT DISTINCT (restaurant_id, table_id, attempt_kind, client_fingerprint_hash, window_started_at)
);

ALTER TABLE table_access_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE table_access_attempts FROM anon, authenticated;
CREATE INDEX IF NOT EXISTS table_access_attempts_limit_idx
  ON table_access_attempts (restaurant_id, table_id, attempt_kind, client_fingerprint_hash, window_started_at DESC);
