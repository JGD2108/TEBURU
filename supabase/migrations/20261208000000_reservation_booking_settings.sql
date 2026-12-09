ALTER TABLE restaurant_settings
  ADD COLUMN IF NOT EXISTS reservation_timezone TEXT NOT NULL DEFAULT 'America/Bogota',
  ADD COLUMN IF NOT EXISTS reservation_minimum_notice_minutes INTEGER NOT NULL DEFAULT 0 CHECK (reservation_minimum_notice_minutes BETWEEN 0 AND 525600),
  ADD COLUMN IF NOT EXISTS reservation_duration_minutes INTEGER NOT NULL DEFAULT 90 CHECK (reservation_duration_minutes BETWEEN 1 AND 1440);
