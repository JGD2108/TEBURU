-- Store the name displayed when the order was placed.  Menu records may later
-- be renamed or disabled, but historic tickets must remain readable.
ALTER TABLE order_items
  ADD COLUMN item_name TEXT;

UPDATE order_items oi
SET item_name = mi.name
FROM menu_items mi
WHERE mi.id = oi.menu_item_id
  AND oi.item_name IS NULL;

ALTER TABLE order_items
  ALTER COLUMN item_name SET NOT NULL,
  ADD CONSTRAINT order_items_item_name_not_blank CHECK (char_length(btrim(item_name)) > 0);

-- The KDS subscribes to postgres_changes on public.order_items.  Keep the
-- publication repairable for environments where the Supabase publication is
-- present, while allowing plain PostgreSQL integration databases to migrate.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (
       SELECT 1 FROM pg_publication_tables
       WHERE pubname = 'supabase_realtime'
         AND schemaname = 'public'
         AND tablename = 'order_items'
     ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.order_items;
  END IF;
END $$;
