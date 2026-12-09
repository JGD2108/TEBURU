CREATE INDEX table_reservations_expiry_candidates_idx ON public.table_reservations (starts_at)
  WHERE status IN ('pending', 'confirmed') AND arrived_at IS NULL;

CREATE FUNCTION public.expire_reservations(
  as_of timestamptz DEFAULT statement_timestamp(),
  target_restaurant_id uuid DEFAULT NULL
) RETURNS integer
LANGUAGE sql
SET search_path = ''
AS $$
  WITH eligible AS (
    SELECT r.id, r.status
    FROM public.table_reservations r
    LEFT JOIN public.restaurant_settings s ON s.restaurant_id = r.restaurant_id
    WHERE ($2 IS NULL OR r.restaurant_id = $2)
      AND r.status IN ('pending', 'confirmed')
      AND r.arrived_at IS NULL
      AND r.starts_at < $1
      AND $1 > r.starts_at + COALESCE(s.reservation_no_show_minutes, 30) * interval '1 minute'
    ORDER BY r.id
    FOR UPDATE OF r SKIP LOCKED
  ), expired AS (
    UPDATE public.table_reservations r
    SET status = 'no_show', no_show_at = $1, released_at = $1, updated_at = $1
    FROM eligible
    WHERE r.id = eligible.id
    RETURNING r.id, r.restaurant_id, eligible.status AS previous_status
  ), audited AS (
    INSERT INTO public.table_operation_events
      (restaurant_id, operation, reservation_id, table_ids, previous_state, next_state, metadata, created_at)
    SELECT e.restaurant_id, 'reservation_no_show', e.id,
      ARRAY(SELECT rt.table_id FROM public.reservation_tables rt WHERE rt.reservation_id = e.id ORDER BY rt.table_id),
      jsonb_build_object('status', e.previous_status), jsonb_build_object('status', 'no_show'),
      jsonb_build_object('source', 'automatic_expiry'), $1
    FROM expired e
    RETURNING 1
  )
  SELECT count(*)::int FROM audited;
$$;

REVOKE EXECUTE ON FUNCTION public.expire_reservations(timestamptz, uuid) FROM PUBLIC;

CREATE FUNCTION public.expire_reservations_after_tolerance_decrease() RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  PERFORM public.expire_reservations(statement_timestamp(), NEW.restaurant_id);
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.expire_reservations_after_tolerance_decrease() FROM PUBLIC;

CREATE TRIGGER expire_reservations_after_tolerance_decrease
AFTER UPDATE OF reservation_no_show_minutes ON public.restaurant_settings
FOR EACH ROW
WHEN (NEW.reservation_no_show_minutes < OLD.reservation_no_show_minutes)
EXECUTE FUNCTION public.expire_reservations_after_tolerance_decrease();

DO $permissions$
DECLARE
  browser_role name;
BEGIN
  FOR browser_role IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated') LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION public.expire_reservations(timestamptz, uuid) FROM %I', browser_role);
    EXECUTE format('REVOKE EXECUTE ON FUNCTION public.expire_reservations_after_tolerance_decrease() FROM %I', browser_role);
  END LOOP;
END;
$permissions$;

DO $schedule$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'pg_cron') THEN
    RAISE NOTICE 'pg_cron unavailable. Automatic reservation expiry requires pg_cron.';
    RETURN;
  END IF;

  CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;
  PERFORM cron.schedule(
    'teburu-expire-reservations',
    '* * * * *',
    'SELECT public.expire_reservations()'
  );
END;
$schedule$;
