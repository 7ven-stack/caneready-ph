BEGIN;

ALTER TABLE public.farm_lots
  ADD COLUMN row_version uuid NOT NULL DEFAULT gen_random_uuid();

CREATE FUNCTION public.refresh_farm_lot_row_version()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.row_version := gen_random_uuid();
  RETURN NEW;
END;
$$;

CREATE TRIGGER refresh_farm_lot_row_version
  BEFORE INSERT OR UPDATE ON public.farm_lots
  FOR EACH ROW EXECUTE FUNCTION public.refresh_farm_lot_row_version();

NOTIFY pgrst, 'reload schema';
COMMIT;
