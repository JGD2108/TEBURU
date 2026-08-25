-- Replaces the pre-multitenant KDS Realtime policies.  Realtime evaluates the
-- table's SELECT policy for each subscriber, so role-only checks would expose
-- another restaurant's events to any kitchen/admin account.
DO $$
BEGIN
  IF to_regprocedure('auth.uid()') IS NOT NULL THEN
    DROP POLICY IF EXISTS kitchen_realtime_items ON public.order_items;
    DROP POLICY IF EXISTS kitchen_realtime_stations ON public.kitchen_stations;
    DROP POLICY IF EXISTS kitchen_realtime_assignments ON public.menu_item_stations;

    CREATE POLICY kitchen_realtime_items ON public.order_items
      FOR SELECT TO authenticated
      USING (
        EXISTS (
          SELECT 1
          FROM public.staff s
          WHERE s.user_id = (SELECT auth.uid())
            AND s.restaurant_id = order_items.restaurant_id
            AND s.role IN ('admin', 'kitchen')
        )
      );

    CREATE POLICY kitchen_realtime_stations ON public.kitchen_stations
      FOR SELECT TO authenticated
      USING (
        EXISTS (
          SELECT 1
          FROM public.staff s
          WHERE s.user_id = (SELECT auth.uid())
            AND s.restaurant_id = kitchen_stations.restaurant_id
            AND s.role IN ('admin', 'kitchen')
        )
      );

    -- menu_item_stations has no restaurant_id of its own.  Both joined sides
    -- must belong to the staff member's restaurant before exposing a mapping.
    CREATE POLICY kitchen_realtime_assignments ON public.menu_item_stations
      FOR SELECT TO authenticated
      USING (
        EXISTS (
          SELECT 1
          FROM public.staff s
          JOIN public.menu_items mi
            ON mi.id = menu_item_stations.menu_item_id
           AND mi.restaurant_id = s.restaurant_id
          JOIN public.kitchen_stations ks
            ON ks.id = menu_item_stations.station_id
           AND ks.restaurant_id = s.restaurant_id
          WHERE s.user_id = (SELECT auth.uid())
            AND s.role IN ('admin', 'kitchen')
        )
      );
  END IF;
END $$;
