ALTER TABLE public.table_reservations
  ADD COLUMN uses_default_duration boolean NOT NULL DEFAULT false;

-- Legacy staff bookings explicitly supplied an end time. Public bookings used
-- the restaurant default unless a subsequent staff edit supplied another end.
UPDATE public.table_reservations r
SET uses_default_duration = true,
    ends_at = CASE WHEN r.status IN ('pending', 'confirmed', 'arrived')
      THEN r.starts_at + s.reservation_duration_minutes * interval '1 minute'
      ELSE r.ends_at END
FROM public.restaurant_settings s
WHERE s.restaurant_id = r.restaurant_id AND r.management_token_hash IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM public.table_operation_events e
    WHERE e.reservation_id = r.id AND e.restaurant_id = r.restaurant_id
      AND e.operation = 'reservation_updated'
      AND e.next_state ? 'ends_at'
      AND (e.metadata ->> 'source') IS DISTINCT FROM 'customer'
  );

CREATE FUNCTION public.refresh_default_reservation_duration() RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  UPDATE public.table_reservations
  SET ends_at = starts_at + NEW.reservation_duration_minutes * interval '1 minute'
  WHERE restaurant_id = NEW.restaurant_id AND uses_default_duration
    AND status IN ('pending', 'confirmed', 'arrived');
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.refresh_default_reservation_duration() FROM PUBLIC;

CREATE TRIGGER refresh_default_reservation_duration
AFTER UPDATE OF reservation_duration_minutes ON public.restaurant_settings
FOR EACH ROW
WHEN (NEW.reservation_duration_minutes IS DISTINCT FROM OLD.reservation_duration_minutes)
EXECUTE FUNCTION public.refresh_default_reservation_duration();
