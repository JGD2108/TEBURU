-- The leading UUID v4 digits are random. The built-in function keeps
-- provisioning independent of the schema where pgcrypto is installed.
CREATE TABLE guest_recovery_credentials (
  session_user_id UUID PRIMARY KEY REFERENCES session_users(id) ON DELETE CASCADE,
  recovery_id TEXT NOT NULL UNIQUE DEFAULT upper(left(replace(pg_catalog.gen_random_uuid()::text, '-', ''), 12))
    CHECK (recovery_id ~ '^[A-F0-9]{12}$'),
  code TEXT NOT NULL CHECK (code ~ '^[0-9]{4}$')
);

ALTER TABLE guest_recovery_credentials ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON guest_recovery_credentials FROM PUBLIC, anon, authenticated;

CREATE FUNCTION new_guest_recovery_code() RETURNS TEXT
LANGUAGE plpgsql
AS $$
DECLARE
  candidate BIGINT;
BEGIN
  -- Reject the incomplete range so all 10,000 values are equally likely.
  LOOP
    candidate := ('x' || left(pg_catalog.gen_random_uuid()::text, 8))::bit(32)::bigint;
    EXIT WHEN candidate < 4294960000;
  END LOOP;
  RETURN lpad((candidate % 10000)::text, 4, '0');
END;
$$;

CREATE FUNCTION provision_guest_recovery_credential() RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  LOOP
    INSERT INTO guest_recovery_credentials (session_user_id, code)
    VALUES (NEW.id, new_guest_recovery_code())
    ON CONFLICT (recovery_id) DO NOTHING;
    EXIT WHEN FOUND;
  END LOOP;
  RETURN NEW;
END;
$$;

CREATE TRIGGER provision_guest_recovery_credential
AFTER INSERT ON session_users
FOR EACH ROW EXECUTE FUNCTION provision_guest_recovery_credential();

DO $$
BEGIN
  -- Retry any identifier collisions, as the insert trigger does for new profiles.
  LOOP
    INSERT INTO guest_recovery_credentials (session_user_id, code)
    SELECT guest.id, new_guest_recovery_code()
    FROM session_users guest
    WHERE NOT EXISTS (
      SELECT 1 FROM guest_recovery_credentials credential WHERE credential.session_user_id = guest.id
    )
    ON CONFLICT DO NOTHING;
    EXIT WHEN NOT EXISTS (
      SELECT 1 FROM session_users guest
      LEFT JOIN guest_recovery_credentials credential ON credential.session_user_id = guest.id
      WHERE credential.session_user_id IS NULL
    );
  END LOOP;
END;
$$;
