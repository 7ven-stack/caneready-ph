-- Run with psql -X -v ON_ERROR_STOP=1 -f database/verify-security.sql against a
-- disposable LOCAL Supabase database, once after a fresh migration sequence
-- and again after upgrading a local copy of the oldest supported schema.
BEGIN;

INSERT INTO public.farm_lots (
  id, hacienda, planter, sector, variety, crop_class, area_ha, planting_date, crop_age_months
) VALUES ('audit-fixture-rls', 'Fixture', 'Fixture', 'Fixture', 'Fixture', 'Fixture', 1, CURRENT_DATE, 1);
INSERT INTO public.brix_samples (lot_id, top_brix, bottom_brix)
VALUES ('audit-fixture-rls', 20, 21);

DO $$
BEGIN
  IF has_table_privilege('anon', 'public.farm_lots', 'SELECT,INSERT,UPDATE,DELETE')
     OR has_table_privilege('anon', 'public.brix_samples', 'SELECT,INSERT,UPDATE,DELETE') THEN
    RAISE EXCEPTION 'anon unexpectedly has table privileges';
  END IF;
END;
$$;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated","is_anonymous":true}', true);
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.farm_lots) OR EXISTS (SELECT 1 FROM public.brix_samples) THEN
    RAISE EXCEPTION 'anonymous Auth session can read data';
  END IF;
END;
$$;

SELECT set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated","app_metadata":{"role":"readonly"}}', true);
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.farm_lots WHERE id = 'audit-fixture-rls') THEN
    RAISE EXCEPTION 'viewer cannot read the fixture';
  END IF;
  UPDATE public.farm_lots SET area_ha = 2 WHERE id = 'audit-fixture-rls';
  IF FOUND THEN RAISE EXCEPTION 'viewer updated a farm lot'; END IF;
  DELETE FROM public.brix_samples WHERE lot_id = 'audit-fixture-rls';
  IF FOUND THEN RAISE EXCEPTION 'viewer deleted a Brix sample'; END IF;
  BEGIN
    INSERT INTO public.brix_samples (lot_id, top_brix, bottom_brix)
    VALUES ('audit-fixture-rls', 20, 21);
    RAISE EXCEPTION 'viewer inserted a Brix sample';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END;
$$;

SELECT set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-8000-000000000002","role":"authenticated","app_metadata":{"role":"admin"}}', true);
DO $$
DECLARE
  before_version uuid;
  after_version uuid;
BEGIN
  SELECT row_version INTO STRICT before_version FROM public.farm_lots WHERE id = 'audit-fixture-rls';
  UPDATE public.farm_lots SET area_ha = 2 WHERE id = 'audit-fixture-rls'
    AND row_version = before_version RETURNING row_version INTO STRICT after_version;
  IF before_version = after_version THEN RAISE EXCEPTION 'row version did not advance'; END IF;
  UPDATE public.farm_lots SET area_ha = 3 WHERE id = 'audit-fixture-rls' AND row_version = before_version;
  IF FOUND THEN RAISE EXCEPTION 'stale version updated the lot'; END IF;
  INSERT INTO public.brix_samples (lot_id, top_brix, bottom_brix)
  VALUES ('audit-fixture-rls', 19, 20);
  DELETE FROM public.farm_lots WHERE id = 'audit-fixture-rls';
  IF NOT FOUND THEN RAISE EXCEPTION 'editor could not delete the lot'; END IF;
END;
$$;

ROLLBACK;
