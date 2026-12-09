ALTER TABLE bill_splits ADD COLUMN archived_at timestamptz;

UPDATE bill_splits bs
SET archived_at = coalesce(s.ended_at, bs.updated_at)
FROM sessions s
WHERE s.id = bs.session_id AND s.restaurant_id = bs.restaurant_id
  AND s.status = 'closed' AND bs.status IN ('requested', 'acknowledged');
