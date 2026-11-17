begin;

create schema if not exists extensions;
create extension if not exists postgis with schema extensions;
set local search_path = pg_catalog, extensions, public, pg_temp;

-- PostGIS validates the partition. Retain the existing Leaflet storage format.
create or replace function public.split_farm_lot(
  lot_id text, expected_row_version text, piece_a jsonb, piece_b jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = pg_catalog, extensions, public, pg_temp
as $$
declare
  source_row public.farm_lots%rowtype;
  source_rings jsonb;
  source_coordinates jsonb;
  source_shape geometry;
  parts geometry[];
  original_area double precision;
  part_area double precision;
  outer_area double precision;
  coordinates jsonb;
  rings jsonb;
  center_point geometry;
  label_data public.farm_lots.label_pos%type;
  cut_data public.farm_lots.cut_geometry%type;
  new_id text;
begin
  select * into source_row from public.farm_lots as lot where lot.id = lot_id for update;
  if not found or expected_row_version is null or
    (to_jsonb(source_row)->>'row_version') is distinct from expected_row_version then
    raise exception 'The lot changed or is unavailable. Refresh before splitting.';
  end if;
  if source_row.svg_points is null or jsonb_array_length(coalesce(
    nullif(source_row.multi_coordinates::jsonb, 'null'::jsonb),
    nullif(source_row.label_pos::jsonb->'multiCoordinates', 'null'::jsonb),
    nullif(source_row.dispatch::jsonb->'multiCoordinates', 'null'::jsonb),
    '[]'::jsonb
  )) > 1 then
    raise exception 'Select one saved, unmerged boundary.';
  end if;
  parts := array[
    st_makevalid(st_setsrid(st_geomfromgeojson(piece_a), 4326)),
    st_makevalid(st_setsrid(st_geomfromgeojson(piece_b), 4326))
  ];

  source_rings := jsonb_build_array(source_row.svg_points::jsonb)
    || coalesce(source_row.cut_geometry::jsonb->'holes', '[]'::jsonb);
  select jsonb_agg(r.coordinates order by r.ring_no) into source_coordinates
  from (
    select ring_no, jsonb_agg(jsonb_build_array(pt->1, pt->0) order by point_no) as coordinates
    from jsonb_array_elements(source_rings) with ordinality as boundary(ring, ring_no)
    cross join lateral jsonb_array_elements(
      case when ring->0 = ring->-1 then ring else ring || jsonb_build_array(ring->0) end
    ) with ordinality as vertices(pt, point_no)
    group by ring_no
  ) as r;
  source_shape := st_makevalid(st_setsrid(st_geomfromgeojson(
    jsonb_build_object('type', 'Polygon', 'coordinates', source_coordinates)
  ), 4326));
  original_area := st_area(source_shape::geography, false);
  if original_area is null or original_area <= 0 then
    raise exception 'The saved lot has no usable boundary.';
  end if;

  for i in 1..2 loop
    if parts[i] is null or st_isempty(parts[i]) or st_geometrytype(parts[i]) <> 'ST_Polygon' then
      raise exception 'Both pieces must be valid polygons.';
    end if;
  end loop;

  if st_area(st_intersection(parts[1], parts[2])::geography, false) > greatest(0.01, original_area * 0.000001)
    or st_area(st_symdifference(source_shape, st_union(parts[1], parts[2]))::geography, false) > original_area * 0.005 then
    raise exception 'The pieces overlap or do not preserve the saved lot boundary.';
  end if;

  new_id := left(source_row.id, 19) || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12));
  for i in 1..2 loop
    coordinates := st_asgeojson(parts[i], 9)::jsonb->'coordinates';
    select jsonb_agg(r.points order by r.ring_no) into rings
    from (
      select ring_no, jsonb_agg(jsonb_build_array(pt->1, pt->0) order by point_no) as points
      from jsonb_array_elements(coordinates) with ordinality as boundary(ring, ring_no)
      cross join lateral jsonb_array_elements(ring) with ordinality as vertices(pt, point_no)
      where point_no < jsonb_array_length(ring)
      group by ring_no
    ) as r;

    -- Match the spherical area used by the Turf preview, subtracting interior rings.
    with boundaries as (
      select ring, ring_no, jsonb_array_length(ring) - 1 as n
      from jsonb_array_elements(coordinates) with ordinality as boundary(ring, ring_no)
    ), areas as (
      select ring_no, abs(sum(
        radians((ring->((point_no + 1) % n)->>0)::double precision
          - (ring->((point_no + n - 1) % n)->>0)::double precision)
        * sin(radians((ring->point_no->>1)::double precision))
      )) * (6371008.8 ^ 2 / 20000) as hectares
      from boundaries
      cross join lateral generate_series(0, n - 1) as vertices(point_no)
      group by ring_no
    )
    select sum(case when ring_no = 1 then hectares else -hectares end),
        max(hectares) filter (where ring_no = 1)
      into part_area, outer_area
    from areas;
    if part_area is null or part_area < 0.05 then
      raise exception 'Both resulting plots must be at least 0.05 ha.';
    end if;
    part_area := round(part_area::numeric, 2);
    center_point := st_pointonsurface(parts[i]);
    label_data := (coalesce(source_row.label_pos::jsonb, '{}'::jsonb) - 'multiCoordinates')
      || jsonb_build_object('lat', st_y(center_point), 'lng', st_x(center_point));
    cut_data := null;
    if jsonb_array_length(rings) > 1 then
      cut_data := jsonb_build_object(
        'holes', rings - 0,
        'original', jsonb_build_object(
          'rings', jsonb_build_array(rings->0),
          'areaHa', round(outer_area::numeric, 2)
        ),
        'revision', coalesce((source_row.cut_geometry::jsonb->>'revision')::integer, 0) + 1
      );
    end if;

    if i = 1 then
      update public.farm_lots as lot
      set svg_points = (rings->0)::text, label_pos = label_data, area_ha = part_area,
          multi_coordinates = null, cut_geometry = cut_data,
          dispatch = source_row.dispatch::jsonb - 'multiCoordinates'
      where lot.id = lot_id;
      if not found then raise exception 'Your account cannot update the original lot.'; end if;
    else
      insert into public.farm_lots (
        id, hacienda, planter, sector, variety, crop_class, expected_tc_ha, planting_date, crop_age_months,
        svg_points, label_pos, area_ha, cut_geometry, dispatch
      ) values (
        new_id, source_row.hacienda, source_row.planter, source_row.sector, source_row.variety, source_row.crop_class,
        source_row.expected_tc_ha, source_row.planting_date, source_row.crop_age_months,
        (rings->0)::text,
        to_jsonb(label_data) - array['harvestEntries','tonsNetCane','tons_net_cane','lkgTc','lkg_tc'],
        part_area, cut_data,
        source_row.dispatch::jsonb - array['harvestEntries','harvestOngoing','harvestActivity','multiCoordinates']
      );
    end if;
  end loop;
  return jsonb_build_object('new_id', new_id);
end;
$$;

revoke all on function public.split_farm_lot(text, text, jsonb, jsonb) from public, anon;
grant execute on function public.split_farm_lot(text, text, jsonb, jsonb) to authenticated;

commit;
