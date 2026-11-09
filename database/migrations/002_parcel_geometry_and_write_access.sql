BEGIN;

ALTER TABLE public.farm_lots
  ADD COLUMN IF NOT EXISTS multi_coordinates jsonb,
  ADD COLUMN IF NOT EXISTS cut_geometry jsonb;

-- Match the role check in src/utils/lotPermissions.js. App metadata is set by admins.
CREATE OR REPLACE FUNCTION public.can_edit_farm_lots()
RETURNS boolean
LANGUAGE sql STABLE
SET search_path = ''
AS $$
  SELECT CASE auth.jwt()->'app_metadata'->>'role'
    WHEN 'readonly' THEN false
    WHEN 'admin' THEN true
    ELSE COALESCE(lower(btrim(auth.jwt()->>'email')) = 'hawaiianphilippine@gmail.com', false)
  END;
$$;

ALTER TABLE public.farm_lots ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'farm_lots'
      AND cmd IN ('SELECT', 'ALL') AND permissive = 'PERMISSIVE'
      AND roles && ARRAY['public', 'authenticated']::name[]
  ) THEN
    CREATE POLICY "Signed-in users can view farm lots"
      ON public.farm_lots FOR SELECT TO authenticated USING (true);
  END IF;
END;
$$;
CREATE POLICY "Editors can manage farm lots"
  ON public.farm_lots TO authenticated
  USING (public.can_edit_farm_lots()) WITH CHECK (public.can_edit_farm_lots());

-- Restrictive policies also apply when an older permissive policy grants access.
CREATE POLICY "Farm lot inserts require an editor"
  ON public.farm_lots AS RESTRICTIVE FOR INSERT WITH CHECK (public.can_edit_farm_lots());
CREATE POLICY "Farm lot updates require an editor"
  ON public.farm_lots AS RESTRICTIVE FOR UPDATE
  USING (public.can_edit_farm_lots()) WITH CHECK (public.can_edit_farm_lots());
CREATE POLICY "Farm lot deletes require an editor"
  ON public.farm_lots AS RESTRICTIVE FOR DELETE USING (public.can_edit_farm_lots());

CREATE POLICY "Brix sample inserts require an editor"
  ON public.brix_samples AS RESTRICTIVE FOR INSERT WITH CHECK (public.can_edit_farm_lots());
CREATE POLICY "Brix sample updates require an editor"
  ON public.brix_samples AS RESTRICTIVE FOR UPDATE
  USING (public.can_edit_farm_lots()) WITH CHECK (public.can_edit_farm_lots());
CREATE POLICY "Brix sample deletes require an editor"
  ON public.brix_samples AS RESTRICTIVE FOR DELETE USING (public.can_edit_farm_lots());

CREATE OR REPLACE FUNCTION public.protect_active_parcel_cut()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.cut_geometry IS NOT DISTINCT FROM OLD.cut_geometry
     AND (OLD.cut_geometry->>'original' IS NOT NULL
       OR COALESCE(jsonb_array_length(OLD.cut_geometry->'holes'), 0) > 0)
     AND (NEW.svg_points IS DISTINCT FROM OLD.svg_points
       OR NEW.multi_coordinates IS DISTINCT FROM OLD.multi_coordinates
       OR NEW.area_ha IS DISTINCT FROM OLD.area_ha) THEN
    RAISE EXCEPTION 'Restore the parcel cuts before changing its boundary or area.';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER protect_active_parcel_cut
  BEFORE UPDATE OF svg_points, multi_coordinates, area_ha ON public.farm_lots
  FOR EACH ROW EXECUTE FUNCTION public.protect_active_parcel_cut();

CREATE OR REPLACE FUNCTION public.unmerge_farm_lot(source_id text, parts jsonb)
RETURNS SETOF public.farm_lots
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  source public.farm_lots;
  part jsonb;
  current_rings jsonb;
  requested_rings jsonb;
  unique_ids integer;
  meta jsonb;
BEGIN
  IF NOT public.can_edit_farm_lots() THEN
    RAISE EXCEPTION 'Read-only account' USING ERRCODE = '42501';
  END IF;

  SELECT lot.* INTO source FROM public.farm_lots AS lot WHERE lot.id = source_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Parcel no longer exists. Refresh the map before unmerging.';
  END IF;
  IF source.cut_geometry->>'original' IS NOT NULL
     OR COALESCE(jsonb_array_length(source.cut_geometry->'holes'), 0) > 0 THEN
    RAISE EXCEPTION 'Restore the parcel cuts before unmerging its slices.';
  END IF;

  current_rings := COALESCE(NULLIF(source.multi_coordinates, 'null'::jsonb),
    CASE WHEN source.cut_geometry IS NULL THEN COALESCE(
      NULLIF(source.label_pos->'multiCoordinates', 'null'::jsonb),
      NULLIF(source.dispatch->'multiCoordinates', 'null'::jsonb)
    ) END);
  SELECT jsonb_agg(item->'ring' ORDER BY position), count(DISTINCT item->>'id')
    INTO requested_rings, unique_ids
    FROM jsonb_array_elements(parts) WITH ORDINALITY AS requested(item, position);

  IF requested_rings IS NULL OR jsonb_array_length(requested_rings) < 2
     OR current_rings IS DISTINCT FROM requested_rings
     OR jsonb_array_length(requested_rings) <> unique_ids
     OR parts->0->>'id' IS DISTINCT FROM source_id THEN
    RAISE EXCEPTION 'Parcel slices changed. Refresh the map before unmerging.';
  END IF;

  FOR part IN SELECT value FROM jsonb_array_elements(parts) LOOP
    meta := (COALESCE(source.label_pos, '{}'::jsonb) - 'multiCoordinates') ||
      jsonb_build_object('lat', part->'latitude', 'lng', part->'longitude');
    IF part->>'id' = source_id THEN
      RETURN QUERY UPDATE public.farm_lots AS lot SET
        svg_points = (part->'ring')::text,
        area_ha = (part->>'areaHa')::numeric,
        multi_coordinates = NULL,
        cut_geometry = '{"holes": [], "original": null}'::jsonb,
        label_pos = meta,
        dispatch = source.dispatch - 'multiCoordinates'
      WHERE lot.id = source_id RETURNING lot.*;
    ELSE
      RETURN QUERY INSERT INTO public.farm_lots (
        id, hacienda, planter, sector, variety, crop_class, area_ha, expected_tc_ha,
        planting_date, crop_age_months, svg_points, label_pos, dispatch
      ) VALUES (
        part->>'id', source.hacienda, source.planter, source.sector, source.variety,
        source.crop_class, (part->>'areaHa')::numeric, source.expected_tc_ha,
        source.planting_date, source.crop_age_months, (part->'ring')::text,
        meta || '{"tonsNetCane": null, "harvestEntries": []}'::jsonb,
        (COALESCE(source.dispatch, '{}'::jsonb) - 'multiCoordinates') || '{"harvestEntries": []}'::jsonb
      ) RETURNING *;
    END IF;
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.unmerge_farm_lot(text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.unmerge_farm_lot(text, jsonb) TO authenticated;

COMMIT;
