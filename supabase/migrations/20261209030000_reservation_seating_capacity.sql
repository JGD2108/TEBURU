ALTER TABLE sessions ADD COLUMN reservation_guest_limit integer
  CHECK (reservation_guest_limit > 0);
