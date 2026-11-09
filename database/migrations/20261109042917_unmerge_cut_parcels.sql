CREATE OR REPLACE FUNCTION public.unmerge_farm_lot_with_cuts(
  source_id text, parts jsonb, expected_cut jsonb, expected_area numeric
)
RETURNS SETOF public.farm_lots
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  source public.farm_lots;
  part jsonb;
  source_rings jsonb;
  split_rings jsonb;
  split_holes jsonb;
  split_originals jsonb;
  split_area numeric;
  split_original_area numeric;
  split_count integer;
  metadata jsonb;
  part_cut jsonb;
  part_multi jsonb;
BEGIN
  IF NOT public.can_edit_farm_lots() THEN
    RAISE EXCEPTION 'Read-only account' USING ERRCODE = '42501';
  END IF;

  SELECT lot.* INTO source FROM public.farm_lots AS lot WHERE lot.id = source_id FOR UPDATE;
  IF NOT FOUND OR source.area_ha IS DISTINCT FROM expected_area
     OR source.cut_geometry IS DISTINCT FROM NULLIF(expected_cut, 'null'::jsonb) THEN
    RAISE EXCEPTION 'The parcel changed. Refresh the map before unmerging again.';
  END IF;

  IF jsonb_typeof(parts) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'The split parcel data is incomplete.';
  END IF;
  SELECT count(DISTINCT item->>'id'), sum((item->>'areaHa')::numeric),
         sum(COALESCE((item->'cutGeometry'->'original'->>'areaHa')::numeric, (item->>'areaHa')::numeric))
    INTO split_count, split_area, split_original_area
    FROM jsonb_array_elements(parts) AS split(item);
  IF split_count < 2 OR split_count <> jsonb_array_length(parts)
     OR parts->0->>'id' IS DISTINCT FROM source_id OR split_area IS DISTINCT FROM source.area_ha
     OR EXISTS (
       SELECT FROM jsonb_array_elements(parts) AS split(item)
       WHERE (item->>'areaHa')::numeric IS NULL OR (item->>'areaHa')::numeric <= 0
          OR COALESCE(jsonb_array_length(item->'rings'), 0) = 0
     ) THEN
    RAISE EXCEPTION 'The split must keep every slice and the recorded hectarage.';
  END IF;

  source_rings := COALESCE(
    NULLIF(source.multi_coordinates, 'null'::jsonb),
    NULLIF(source.label_pos->'multiCoordinates', 'null'::jsonb),
    NULLIF(source.dispatch->'multiCoordinates', 'null'::jsonb)
  );

  SELECT jsonb_agg(ring ORDER BY ring) INTO split_rings
    FROM jsonb_array_elements(parts) AS split(item),
         LATERAL jsonb_array_elements(item->'rings') AS shapes(ring);
  IF split_rings IS DISTINCT FROM (
    SELECT jsonb_agg(ring ORDER BY ring) FROM jsonb_array_elements(source_rings) AS shapes(ring)
  ) THEN
    RAISE EXCEPTION 'The split does not match the saved parcel slices.';
  END IF;

  SELECT jsonb_agg(hole ORDER BY hole) INTO split_holes
    FROM jsonb_array_elements(parts) AS split(item),
         LATERAL jsonb_array_elements(item->'cutGeometry'->'holes') AS shapes(hole);
  IF source.cut_geometry IS NOT NULL AND split_holes IS DISTINCT FROM (
    SELECT jsonb_agg(hole ORDER BY hole)
      FROM jsonb_array_elements(source.cut_geometry->'holes') AS shapes(hole)
  ) THEN
    RAISE EXCEPTION 'The split does not preserve every saved hole.';
  END IF;

  IF source.cut_geometry->'original'->'rings' IS NOT NULL THEN
    SELECT jsonb_agg(item->'originalRing' ORDER BY item->'originalRing') INTO split_originals
      FROM jsonb_array_elements(parts) AS split(item);
    IF split_originals IS DISTINCT FROM (
      SELECT jsonb_agg(ring ORDER BY ring)
        FROM jsonb_array_elements(source.cut_geometry->'original'->'rings') AS shapes(ring)
    ) OR (source.cut_geometry->'original'->>'areaHa' IS NOT NULL
       AND split_original_area IS DISTINCT FROM (source.cut_geometry->'original'->>'areaHa')::numeric)
       OR EXISTS (
         SELECT FROM jsonb_array_elements(parts) AS split(item)
         WHERE item->'cutGeometry'->'original'->'rings' IS NOT NULL
           AND item->'cutGeometry'->'original'->'rings' IS DISTINCT FROM jsonb_build_array(item->'originalRing')
       ) THEN
      RAISE EXCEPTION 'The split does not preserve the original boundaries and hectarage.';
    END IF;
  END IF;

  FOR part IN SELECT value FROM jsonb_array_elements(parts) LOOP
    metadata := (COALESCE(source.label_pos, '{}'::jsonb) - 'multiCoordinates') ||
      jsonb_build_object('lat', part->'latitude', 'lng', part->'longitude');
    part_cut := (part->'cutGeometry') || jsonb_build_object(
      'revision', COALESCE((source.cut_geometry->>'revision')::integer, 0) + 1
    );
    part_multi := CASE WHEN jsonb_array_length(part->'rings') > 1 THEN part->'rings' END;

    IF part->>'id' = source_id THEN
      RETURN QUERY UPDATE public.farm_lots AS lot SET
        svg_points = (part->'rings'->0)::text,
        area_ha = (part->>'areaHa')::numeric,
        multi_coordinates = part_multi,
        cut_geometry = part_cut,
        label_pos = metadata,
        dispatch = source.dispatch - 'multiCoordinates'
      WHERE lot.id = source_id RETURNING lot.*;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Could not update the parcel selected to keep.';
      END IF;
    ELSE
      RETURN QUERY INSERT INTO public.farm_lots (
        id, hacienda, planter, sector, variety, crop_class, area_ha, expected_tc_ha,
        planting_date, crop_age_months, svg_points, multi_coordinates, cut_geometry, label_pos, dispatch
      ) VALUES (
        part->>'id', source.hacienda, source.planter, source.sector, source.variety,
        source.crop_class, (part->>'areaHa')::numeric, source.expected_tc_ha,
        source.planting_date, source.crop_age_months, (part->'rings'->0)::text, part_multi, part_cut,
        metadata || '{"tonsNetCane": null, "harvestEntries": []}'::jsonb,
        (COALESCE(source.dispatch, '{}'::jsonb) - 'multiCoordinates') || '{"harvestEntries": []}'::jsonb
      ) RETURNING *;
    END IF;
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.unmerge_farm_lot_with_cuts(text, jsonb, jsonb, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.unmerge_farm_lot_with_cuts(text, jsonb, jsonb, numeric) TO authenticated;
NOTIFY pgrst, 'reload schema';
