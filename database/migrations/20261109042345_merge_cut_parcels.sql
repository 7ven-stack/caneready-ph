CREATE OR REPLACE FUNCTION public.merge_farm_lots_with_cuts(
  primary_id text, sources jsonb, merged_geometry jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  source_ids text[];
  source_count integer;
  matched_count integer;
  planter_count integer;
  total_area numeric;
  merged_lot public.farm_lots;
  deleted_count integer;
BEGIN
  IF NOT public.can_edit_farm_lots() THEN
    RAISE EXCEPTION 'Read-only account' USING ERRCODE = '42501';
  END IF;

  IF jsonb_typeof(sources) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Select at least two parcels to merge.';
  END IF;
  SELECT array_agg(DISTINCT item->>'id') INTO source_ids
    FROM jsonb_array_elements(sources) AS source(item);
  source_count := jsonb_array_length(sources);
  IF source_count < 2 OR cardinality(source_ids) <> source_count
     OR array_position(source_ids, NULL) IS NOT NULL
     OR NOT COALESCE(primary_id = ANY(source_ids), false) THEN
    RAISE EXCEPTION 'Select at least two distinct parcels and choose which parcel to keep.';
  END IF;

  IF jsonb_typeof(merged_geometry->'rings') IS DISTINCT FROM 'array'
     OR jsonb_typeof(merged_geometry->'holes') IS DISTINCT FROM 'array'
     OR jsonb_typeof(merged_geometry->'original'->'rings') IS DISTINCT FROM 'array'
     OR jsonb_typeof(merged_geometry->'original'->'areaHa') IS DISTINCT FROM 'number' THEN
    RAISE EXCEPTION 'The merged cut geometry is incomplete.';
  END IF;
  IF jsonb_array_length(merged_geometry->'rings') < 2
     OR jsonb_array_length(merged_geometry->'original'->'rings') < 2 THEN
    RAISE EXCEPTION 'The merged parcel must include every slice.';
  END IF;

  -- Lock in a consistent order and reject stale geometry before absorbing any parcel.
  PERFORM lot.id FROM public.farm_lots AS lot
    WHERE lot.id = ANY(source_ids)
    ORDER BY lot.id FOR UPDATE;

  SELECT count(*), count(DISTINCT lower(btrim(lot.planter))), sum(lot.area_ha)
    INTO matched_count, planter_count, total_area
    FROM public.farm_lots AS lot
    JOIN jsonb_array_elements(sources) AS source(item) ON lot.id = item->>'id'
    WHERE lot.area_ha = (item->>'areaHa')::numeric
      AND lot.cut_geometry IS NOT DISTINCT FROM NULLIF(item->'cutGeometry', 'null'::jsonb)
      AND (NOT (item ? 'boundary') OR lot.svg_points IS NOT DISTINCT FROM item->>'boundary')
      AND (NOT (item ? 'multiCoordinates') OR NULLIF(lot.multi_coordinates, 'null'::jsonb)
           IS NOT DISTINCT FROM NULLIF(item->'multiCoordinates', 'null'::jsonb));

  IF matched_count <> source_count
     OR total_area IS DISTINCT FROM (merged_geometry->>'areaHa')::numeric THEN
    RAISE EXCEPTION 'A selected parcel changed. Refresh the map before merging again.';
  END IF;
  IF planter_count <> 1 THEN
    RAISE EXCEPTION 'Only parcels from the same planter can be merged.';
  END IF;

  UPDATE public.farm_lots AS lot SET
    svg_points = (merged_geometry->'rings'->0)::text,
    multi_coordinates = merged_geometry->'rings',
    area_ha = total_area,
    cut_geometry = jsonb_build_object(
      'holes', merged_geometry->'holes',
      'original', merged_geometry->'original',
      'revision', COALESCE((lot.cut_geometry->>'revision')::integer, 0) + 1
    )
  WHERE lot.id = primary_id
  RETURNING lot.* INTO merged_lot;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Could not update the parcel selected to keep.';
  END IF;

  DELETE FROM public.farm_lots WHERE id = ANY(source_ids) AND id <> primary_id;
  GET DIAGNOSTICS deleted_count = ROW_COUNT;
  IF deleted_count <> source_count - 1 THEN
    RAISE EXCEPTION 'Could not remove the absorbed parcels. The merge was rolled back.';
  END IF;

  RETURN to_jsonb(merged_lot);
END;
$$;

REVOKE ALL ON FUNCTION public.merge_farm_lots_with_cuts(text, jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.merge_farm_lots_with_cuts(text, jsonb, jsonb) TO authenticated;
NOTIFY pgrst, 'reload schema';
