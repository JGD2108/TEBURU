CREATE TABLE guest_recovery_credentials (
  session_user_id UUID PRIMARY KEY REFERENCES session_users(id) ON DELETE CASCADE,
  recovery_id TEXT NOT NULL UNIQUE DEFAULT upper(encode(gen_random_bytes(6), 'hex'))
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
    candidate := ('x' || encode(gen_random_bytes(4), 'hex'))::bit(32)::bigint;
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

INSERT INTO guest_recovery_credentials (session_user_id, code)
SELECT id, new_guest_recovery_code() FROM session_users
ON CONFLICT (session_user_id) DO NOTHING;
