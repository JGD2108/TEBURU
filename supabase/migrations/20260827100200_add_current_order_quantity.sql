ALTER TABLE order_items
  ADD COLUMN current_quantity integer GENERATED ALWAYS AS (quantity - cancelled_quantity) STORED;

-- Preserve the amount already shown in reports for visits closed before this change.
ALTER TABLE sessions ADD COLUMN use_legacy_history_amount boolean NOT NULL DEFAULT false;
UPDATE sessions SET use_legacy_history_amount = true WHERE status = 'closed';
