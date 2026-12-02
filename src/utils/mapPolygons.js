import L from 'leaflet';

/**
 * Display-only tolerance (screen px) for Leaflet's built-in L.LineUtil.simplify, which
 * L.Polygon applies to projected points ([lat, lng] -> pixel) on every render and
 * which never touches the stored geometry. Leaflet's default (1) is kept at zoom >= 13
 * so normal-zoom rendering is unchanged. Buckets span 2 zoom levels.
 */
export function lowZoomSmoothFactor(zoom) {
  if (!Number.isFinite(zoom) || zoom >= 13) return 1;
  if (zoom >= 11) return 2;
  return 3;
}

function hashRingSample(ring) {
  if (!Array.isArray(ring) || ring.length === 0) return '0';
  const len = ring.length;
  const p0 = ring[0];
  const p1 = ring[len >> 2];
  const p2 = ring[len >> 1];
  const p3 = ring[(len * 3) >> 2];
  const pl = ring[len - 1];
  return (
    `${len}:` +
    `${p0?.[0]},${p0?.[1]};` +
    `${p1?.[0]},${p1?.[1]};` +
    `${p2?.[0]},${p2?.[1]};` +
    `${p3?.[0]},${p3?.[1]};` +
    `${pl?.[0]},${pl?.[1]}`
  );
}

/**
 * Fast signature of a lot's Leaflet [lat, lng] outer rings + hole rings.
 * Used to detect geometry changes so unchanged polygons are never recreated.
 */
export function computePolygonGeomKey(rings, holes) {
  let key = `r${Array.isArray(rings) ? rings.length : 0}`;
  if (Array.isArray(rings)) {
    for (let i = 0; i < rings.length; i += 1) {
      key += '|' + hashRingSample(rings[i]);
    }
  }
  const holeCount = Array.isArray(holes) ? holes.length : 0;
  key += `#h${holeCount}`;
  if (holeCount > 0) {
    for (let i = 0; i < holeCount; i += 1) {
      key += '|' + hashRingSample(holes[i]);
    }
  }
  return key;
}

/**
 * Diff-update Leaflet polygon layers in `group` and `layerMap` (`Map<lotId, entry>`).
 * Preserves existing L.polygon instances when geometry is unchanged, updates geometry
 * in place via `setLatLngs` when coordinates/holes change, and removes deleted or
 * currently-edited lots. Never clears and rebuilds the whole FeatureGroup.
 */
export function reconcileLotPolygons({
  lots,
  group,
  layerMap,
  isEditingMapMode,
  editingLotId,
  holesMap,
  hiddenLotSet,
  selection,
  getLotRings,
  getRingsBounds,
  ringsToLatLngsWithHoles,
  getLotStyle,
  styleKey,
  onPolygonMouseOver,
  onPolygonMouseOut,
  onPolygonClick,
  zoom,
}) {
  const nextIds = new Set();

  for (let idx = 0; idx < lots.length; idx += 1) {
    const lot = lots[idx];
    if (!lot) continue;
    if (isEditingMapMode && editingLotId === lot.id) continue;

    const lotId = lot.id;
    nextIds.add(lotId);

    const rings = getLotRings(lot, idx);
    const lotHoles = lot.holes ?? holesMap[String(lotId)] ?? [];
    const geomKey = computePolygonGeomKey(rings, lotHoles);
    const { style, selected } = getLotStyle(lot, selection);
    const nextStyleKey = styleKey(style);
    const isHidden = hiddenLotSet.has(lotId);

    const existing = layerMap.get(lotId);
    if (existing) {
      existing.lot = lot;

      if (existing.geomKey !== geomKey) {
        existing.rings = rings;
        existing.bounds = getRingsBounds(rings);
        existing.geomKey = geomKey;
        existing.layer.setLatLngs(ringsToLatLngsWithHoles(rings, lotHoles));
      }

      if (existing.key !== nextStyleKey) {
        existing.layer.setStyle(style);
        existing.key = nextStyleKey;
      }

      const inGroup = group.hasLayer(existing.layer);
      if (isHidden && inGroup) {
        group.removeLayer(existing.layer);
      } else if (!isHidden && !inGroup) {
        existing.layer.addTo(group);
      }
      if (!isHidden && selected && group.hasLayer(existing.layer)) {
        existing.layer.bringToFront();
      }
      continue;
    }

    // New polygon: attach stable handlers that look up the latest lot from layerMap.
    const bounds = getRingsBounds(rings);
    // Display-only simplification: stored rings/holes stay full resolution.
    const polygon = L.polygon(ringsToLatLngsWithHoles(rings, lotHoles), {
      ...style,
      smoothFactor: lowZoomSmoothFactor(zoom),
    });

    polygon.on('mouseover', (event) => {
      const current = layerMap.get(lotId)?.lot;
      if (current) onPolygonMouseOver(current, event);
    });
    polygon.on('mouseout', () => {
      onPolygonMouseOut(lotId);
    });
    polygon.on('click', (event) => {
      const current = layerMap.get(lotId)?.lot;
      if (current) onPolygonClick(current, event);
    });

    if (!isHidden) {
      polygon.addTo(group);
      if (selected) polygon.bringToFront();
    }

    layerMap.set(lotId, {
      layer: polygon,
      lot,
      rings,
      bounds,
      geomKey,
      key: nextStyleKey,
    });
  }

  // Remove polygons for lots no longer present (or currently being edited)
  layerMap.forEach((entry, id) => {
    if (!nextIds.has(id)) {
      if (group.hasLayer(entry.layer)) {
        group.removeLayer(entry.layer);
      }
      layerMap.delete(id);
    }
  });
}

