import polygonClipping from 'polygon-clipping';
import { computeCentroidLatLng } from './caneCalculations.js';

const DEG_TO_RAD = Math.PI / 180;
const EDGE_SLIVER_SNAP_METERS = 4.2;
const MIN_VERTEX_STEP_METERS = 0.35;

export function getLocalProjection(refLat = 10.8185, refLng = 123.0145) {
  const latRad = refLat * DEG_TO_RAD;
  const mPerDegLat = 111132.92 - 559.82 * Math.cos(2 * latRad);
  const mPerDegLng = 111412.84 * Math.cos(latRad);
  return {
    toXY([lat, lng]) {
      return [(Number(lng) - refLng) * mPerDegLng, (Number(lat) - refLat) * mPerDegLat];
    },
  };
}

export function distanceMeters(ptA, ptB) {
  if (!ptA || !ptB) return Infinity;
  const proj = getLocalProjection(Number(ptA[0]), Number(ptA[1]));
  const [x2, y2] = proj.toXY(ptB);
  return Math.hypot(x2, y2);
}

function signedRingAreaXY(xyRing) {
  if (!Array.isArray(xyRing) || xyRing.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < xyRing.length; i++) {
    const [x1, y1] = xyRing[i];
    const [x2, y2] = xyRing[(i + 1) % xyRing.length];
    sum += x1 * y2 - x2 * y1;
  }
  return sum / 2;
}

function segmentsIntersectXY(a, b, c, d) {
  const ccw = (p1, p2, p3) =>
    (p3[1] - p1[1]) * (p2[0] - p1[0]) > (p2[1] - p1[1]) * (p3[0] - p1[0]);
  return ccw(a, c, d) !== ccw(b, c, d) && ccw(a, b, c) !== ccw(a, b, d);
}

export function cleanAndValidateRing(rawPoints = [], minStepMeters = MIN_VERTEX_STEP_METERS) {
  if (!Array.isArray(rawPoints)) return [];
  const valid = rawPoints
    .map((pt) =>
      Array.isArray(pt)
        ? [Number(pt[0]), Number(pt[1])]
        : [Number(pt?.lat), Number(pt?.lng)]
    )
    .filter(([lat, lng]) => Number.isFinite(lat) && Number.isFinite(lng));

  if (valid.length < 3) return valid;

  const deduped = [];
  for (const pt of valid) {
    if (deduped.length === 0 || distanceMeters(deduped[deduped.length - 1], pt) >= minStepMeters) {
      deduped.push(pt);
    }
  }
  if (
    deduped.length > 2 &&
    distanceMeters(deduped[0], deduped[deduped.length - 1]) < minStepMeters
  ) {
    deduped.pop();
  }
  if (deduped.length < 3) return deduped;

  const proj = getLocalProjection(deduped[0][0], deduped[0][1]);
  let pts = [...deduped];
  const n = pts.length;
  if (n >= 4 && n <= 80) {
    for (let pass = 0; pass < 3; pass++) {
      let swapped = false;
      const xy = pts.map((p) => proj.toXY(p));
      for (let i = 0; i < n; i++) {
        const iNext = (i + 1) % n;
        for (let j = i + 2; j < n; j++) {
          const jNext = (j + 1) % n;
          if (i === 0 && jNext === 0) continue;
          if (segmentsIntersectXY(xy[i], xy[iNext], xy[j], xy[jNext])) {
            const middle = pts.slice(iNext, j + 1).reverse();
            pts = [...pts.slice(0, iNext), ...middle, ...pts.slice(j + 1)];
            swapped = true;
            break;
          }
        }
        if (swapped) break;
      }
      if (!swapped) break;
    }
  }

  const cleaned = [];
  for (let i = 0; i < pts.length; i++) {
    const prev = pts[(i - 1 + pts.length) % pts.length];
    const curr = pts[i];
    const next = pts[(i + 1) % pts.length];
    const [x1, y1] = proj.toXY(prev);
    const [x2, y2] = proj.toXY(curr);
    const [x3, y3] = proj.toXY(next);
    const ux = x2 - x1;
    const uy = y2 - y1;
    const vx = x3 - x2;
    const vy = y3 - y2;
    const lenU = Math.hypot(ux, uy);
    const lenV = Math.hypot(vx, vy);
    if (lenU < minStepMeters || lenV < minStepMeters) continue;

    const cross = Math.abs(ux * vy - uy * vx) / (lenU * lenV);
    const dot = (ux * vx + uy * vy) / (lenU * lenV);
    if (cross < 0.015 && dot < -0.95) continue;
    cleaned.push(curr);
  }

  return cleaned.length >= 3 ? cleaned : pts;
}

export function projectPointToRing(point, ring = [], cornerBiasMeters = 2.2) {
  if (!point || !Array.isArray(ring) || ring.length < 3) return null;
  const proj = getLocalProjection(Number(ring[0][0]), Number(ring[0][1]));
  const [px, py] = proj.toXY(point);
  const n = ring.length;

  let bestCorner = null;
  for (let i = 0; i < n; i++) {
    const [vx, vy] = proj.toXY(ring[i]);
    const d = Math.hypot(px - vx, py - vy);
    if (!bestCorner || d < bestCorner.distMeters) {
      bestCorner = {
        point: [Number(ring[i][0]), Number(ring[i][1])],
        distMeters: d,
        segIndex: i,
        tSeg: 0,
        perimT: i,
        snapType: 'corner',
      };
    }
  }

  let bestEdge = null;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const [x1, y1] = proj.toXY(ring[i]);
    const [x2, y2] = proj.toXY(ring[j]);
    const dx = x2 - x1;
    const dy = y2 - y1;
    const lenSq = dx * dx + dy * dy;
    let t = lenSq > 1e-10 ? ((px - x1) * dx + (py - y1) * dy) / lenSq : 0;
    t = Math.max(0, Math.min(1, t));
    const cx = x1 + t * dx;
    const cy = y1 + t * dy;
    const d = Math.hypot(px - cx, py - cy);

    if (!bestEdge || d < bestEdge.distMeters) {
      const snappedLatLng =
        t <= 0.001
          ? [Number(ring[i][0]), Number(ring[i][1])]
          : t >= 0.999
          ? [Number(ring[j][0]), Number(ring[j][1])]
          : [
              Number(ring[i][0]) + t * (ring[j][0] - ring[i][0]),
              Number(ring[i][1]) + t * (ring[j][1] - ring[i][1]),
            ];

      bestEdge = {
        point: snappedLatLng,
        distMeters: d,
        segIndex: i,
        tSeg: t,
        perimT: i + t,
        snapType: t <= 0.02 || t >= 0.98 ? 'corner' : 'edge',
      };
    }
  }

  if (
    bestCorner &&
    bestEdge &&
    bestCorner.distMeters <= bestEdge.distMeters + cornerBiasMeters
  ) {
    return bestCorner;
  }
  return bestEdge;
}

export function snapPointToLotBoundary(
  latlng,
  outerRings = [],
  map = null,
  snapPx = 15,
  snapMeters = EDGE_SLIVER_SNAP_METERS
) {
  const rawPt = Array.isArray(latlng)
    ? [Number(latlng[0]), Number(latlng[1])]
    : [Number(latlng?.lat), Number(latlng?.lng)];

  if (!Number.isFinite(rawPt[0]) || !Number.isFinite(rawPt[1])) {
    return { point: rawPt, snapped: false, snapType: null, distMeters: Infinity };
  }

  let best = null;
  for (let rIdx = 0; rIdx < outerRings.length; rIdx++) {
    const ring = outerRings[rIdx];
    const proj = projectPointToRing(rawPt, ring);
    if (proj && (!best || proj.distMeters < best.distMeters)) {
      best = { ...proj, ringIndex: rIdx };
    }
  }

  if (!best) {
    return { point: rawPt, snapped: false, snapType: null, distMeters: Infinity };
  }

  let withinPx = false;
  if (map && typeof map.latLngToContainerPoint === 'function') {
    try {
      const p1 = map.latLngToContainerPoint(rawPt);
      const p2 = map.latLngToContainerPoint(best.point);
      const pxDist = Math.hypot(p1.x - p2.x, p1.y - p2.y);
      withinPx = pxDist <= snapPx;
    } catch {}
  }

  if (best.distMeters <= snapMeters || withinPx) {
    return {
      point: best.point,
      snapped: true,
      snapType: best.snapType,
      ringIndex: best.ringIndex,
      segIndex: best.segIndex,
      perimT: best.perimT,
      distMeters: best.distMeters,
    };
  }

  return {
    point: [Number(rawPt[0].toFixed(6)), Number(rawPt[1].toFixed(6))],
    snapped: false,
    snapType: null,
    ringIndex: best.ringIndex,
    distMeters: best.distMeters,
  };
}

export function getLotOuterRings(lot, savedMultiMap = {}) {
  if (!lot) return [];
  const multi = lot.multiCoordinates ?? (lot.cutGeometry ? null : savedMultiMap[String(lot.id)]);
  if (Array.isArray(multi) && multi.length > 1) {
    return multi.filter((ring) => Array.isArray(ring) && ring.length >= 3);
  }
  return Array.isArray(lot.coordinates) && lot.coordinates.length >= 3
    ? [lot.coordinates]
    : [];
}

function ringAreaHa(ring) {
  const projection = getLocalProjection(Number(ring[0][0]), Number(ring[0][1]));
  return Math.abs(signedRingAreaXY(ring.map((point) => projection.toXY(point)))) / 10000;
}

function exteriorAreaHa(polygons) {
  return polygons.reduce((sum, [outer]) => sum + ringAreaHa(outer), 0);
}

function netAreaHa(polygons) {
  return exteriorAreaHa(polygons) - polygons.reduce(
    (sum, [, ...holes]) => sum + holes.reduce((area, hole) => area + ringAreaHa(hole), 0),
    0
  );
}

function toLotGeometry(polygons) {
  const ordered = [...polygons].sort(([a], [b]) => ringAreaHa(b) - ringAreaHa(a));
  const outerRings = ordered.map(([outer]) => outer.slice(0, -1));
  const coordinates = outerRings[0];
  return {
    coordinates,
    multiCoordinates: outerRings.length > 1 ? outerRings : null,
    holes: ordered.flatMap(([, ...holes]) => holes.map((hole) => hole.slice(0, -1))),
    ...computeCentroidLatLng({ coordinates }),
  };
}

function subtractCut(outerRings, holes, cutRing) {
  const subject = outerRings.map((ring) => [ring]);
  const before = holes.length > 0
    ? polygonClipping.difference(subject, holes.map((hole) => [hole]))
    : polygonClipping.union(subject);
  const after = polygonClipping.difference(before, [cutRing]);
  const beforeArea = netAreaHa(before);
  const afterArea = netAreaHa(after);
  if (afterArea < 0.005) {
    return { ok: false, error: 'Cutout removes the entire parcel. Draw a smaller cutout.' };
  }
  if (beforeArea - afterArea < 0.000001) {
    return { ok: false, error: 'The cutout does not remove any remaining parcel area.' };
  }

  const edgeClip = before.length !== after.length ||
    exteriorAreaHa(before) - exteriorAreaHa(after) > 0.000001;
  const geometry = toLotGeometry(after);
  return {
    ok: true,
    mode: edgeClip ? 'edge-clip' : 'interior-hole',
    ...geometry,
    holeAreaHa: Number((beforeArea - afterArea).toFixed(2)),
    nextAreaHa: Number(afterArea.toFixed(2)),
    previewOuterRings: edgeClip ? (geometry.multiCoordinates || [geometry.coordinates]) : [],
  };
}

export function computeCutGeometry(lot, rawHolePoints = [], existingHoles = [], savedMultiMap = {}) {
  const outerRings = getLotOuterRings(lot, savedMultiMap);
  if (outerRings.length === 0) {
    return { ok: false, error: 'Lot has no valid boundary coordinates.' };
  }

  const cutRing = cleanAndValidateRing(rawHolePoints);
  if (cutRing.length < 3 || ringAreaHa(cutRing) < 0.000001) {
    return { ok: false, error: 'Draw a cutout with at least 3 distinct corners and a measurable area.' };
  }

  try {
    return subtractCut(outerRings, existingHoles, cutRing);
  } catch {
    return { ok: false, error: 'Could not cut this geometry. Check the parcel boundary and cutout shape.' };
  }
}

function snapHoleToEdge(hole, outerRings) {
  const points = hole.map((point) => snapPointToLotBoundary(point, outerRings, null, 0, 9));
  const counts = new Map();
  for (const point of points) {
    if (point.snapped) counts.set(point.ringIndex, (counts.get(point.ringIndex) || 0) + 1);
  }
  const target = [...counts].find(([, count]) => count >= 2);
  if (!target) return null;
  return points.map((point, index) =>
    point.snapped && point.ringIndex === target[0] ? point.point : hole[index]
  );
}

export function canSnapExistingHolesToEdge(lot, existingHoles = [], savedMultiMap = {}) {
  const outerRings = getLotOuterRings(lot, savedMultiMap);
  return existingHoles.some((hole) => snapHoleToEdge(hole, outerRings));
}

export function snapExistingHolesToOuterEdge(lot, existingHoles = [], savedMultiMap = {}) {
  let outerRings = getLotOuterRings(lot, savedMultiMap);
  let holes = existingHoles;
  let fixedCount = 0;
  let geometry;
  while (holes.length > 0) {
    let result;
    for (const [index, hole] of holes.entries()) {
      const snapped = snapHoleToEdge(hole, outerRings);
      if (!snapped) continue;
      const candidate = computeCutGeometry(
        { coordinates: outerRings[0], multiCoordinates: outerRings },
        snapped,
        holes.filter((_, i) => i !== index)
      );
      if (candidate.ok && candidate.mode === 'edge-clip' && candidate.holes.length < holes.length) {
        result = candidate;
        break;
      }
    }
    if (!result) break;
    geometry = result;
    outerRings = result.multiCoordinates || [result.coordinates];
    holes = result.holes;
    fixedCount++;
  }

  return fixedCount > 0
    ? { ...geometry, fixedCount }
    : { ok: false, error: 'No border slivers detected on existing holes.' };
}

export function getOriginalLotGeometry(lot, savedMultiMap = {}) {
  if (lot.originalGeometry) return lot.originalGeometry;
  const rings = getLotOuterRings(lot, savedMultiMap);
  if (lot.originalCoordinates?.length >= 3) {
    rings[0] = lot.originalCoordinates;
  }
  const areaHa = lot.originalCoordinates || lot.holes?.length
    ? rings.reduce((sum, ring) => sum + ringAreaHa(ring), 0)
    : Number(lot.areaHa);
  return { rings, areaHa: Number.isFinite(areaHa) ? Number(areaHa.toFixed(2)) : null };
}

export function buildMergedCutGeometry(lots) {
  if (lots.length < 2) return { ok: false, error: 'Select at least two parcels to merge.' };
  const currentRings = lots.map((lot) => getLotOuterRings(lot));
  const originals = lots.map((lot) => getOriginalLotGeometry(lot));
  if (currentRings.some((rings) => !rings.length) || originals.some(({ rings }) => !rings.length)) {
    return { ok: false, error: 'Every selected parcel needs a valid boundary before merging.' };
  }

  const byArea = (a, b) => ringAreaHa(b) - ringAreaHa(a);
  const rings = currentRings.flat().sort(byArea);
  const areaHa = Number(lots.reduce((sum, lot) => sum + Number(lot.areaHa), 0).toFixed(2));
  if (!Number.isFinite(areaHa)) return { ok: false, error: 'A selected parcel has invalid hectarage.' };
  const originalArea = originals.reduce((sum, original) =>
    sum + (original.areaHa ?? original.rings.reduce((area, ring) => area + ringAreaHa(ring), 0)), 0);
  return {
    ok: true,
    areaHa,
    coordinates: rings[0],
    multiCoordinates: rings,
    holes: lots.flatMap((lot) => lot.holes ?? []),
    originalGeometry: {
      rings: originals.flatMap((original) => original.rings).sort(byArea),
      areaHa: Number(originalArea.toFixed(2)),
    },
  };
}

function containingRing(inner, rings) {
  const area = ringAreaHa(inner);
  if (area <= 0) return -1;
  const matches = rings.map((ring, index) => ({
    index,
    covered: exteriorAreaHa(polygonClipping.intersection([inner], [ring])),
  })).filter(({ covered }) => covered >= area * (1 - 1e-5));
  return matches.length === 1 ? matches[0].index : -1;
}

function allocateHectares(total, weights) {
  const cents = Math.round(total * 100);
  const weightSum = weights.reduce((sum, weight) => sum + weight, 0);
  let cumulativeWeight = 0;
  let previousCents = 0;
  return weights.map((weight) => {
    cumulativeWeight += weight;
    const cumulativeCents = weightSum ? Math.round(cents * cumulativeWeight / weightSum) : 0;
    const amount = (cumulativeCents - previousCents) / 100;
    previousCents = cumulativeCents;
    return amount;
  });
}

export function buildUnmergedCutParts(lot, savedMultiMap = {}) {
  const current = getLotOuterRings(lot, savedMultiMap);
  const original = getOriginalLotGeometry(lot, savedMultiMap);
  const invalid = { ok: false, error: 'The saved cut boundaries could not be matched safely to separate parcels.' };
  const groups = new Map();
  const owners = [];

  try {
    for (const ring of current) {
      const index = containingRing(ring, original.rings);
      if (index < 0) return invalid;
      if (!groups.has(index)) groups.set(index, { rings: [], holes: [] });
      const group = groups.get(index);
      group.rings.push(ring);
      owners.push(group);
    }
    for (const hole of lot.holes ?? []) {
      const index = containingRing(hole, current);
      if (index < 0) return invalid;
      owners[index].holes.push(hole);
    }
  } catch {
    return invalid;
  }

  if (groups.size < 2 || groups.size !== original.rings.length) return invalid;
  const slices = [...groups].map(([index, group]) => {
    const originalRing = original.rings[index];
    const originalArea = ringAreaHa(originalRing);
    const net = group.rings.reduce((sum, ring) => sum + ringAreaHa(ring), 0) -
      group.holes.reduce((sum, hole) => sum + ringAreaHa(hole), 0);
    const difference = originalArea - net;
    const removed = difference > originalArea * 1e-5 ? difference : 0;
    return { ...group, originalRing, net, removed };
  });

  const totalArea = Number(lot.areaHa);
  const restoredArea = original.areaHa ?? original.rings.reduce((sum, ring) => sum + ringAreaHa(ring), 0);
  if (!Number.isFinite(totalArea) || !Number.isFinite(restoredArea) || slices.some(({ net }) => net <= 0)) return invalid;
  const areas = allocateHectares(totalArea, slices.map(({ net }) => net));
  const removedAreas = allocateHectares(restoredArea - totalArea, slices.map(({ removed }) => removed));
  const parts = slices.map(({ rings, holes, originalRing, removed }, index) => {
    const areaHa = areas[index];
    const hasCut = holes.length > 0 || rings.length > 1 || removed > 1e-6;
    return {
      rings,
      originalRing,
      areaHa,
      cutGeometry: {
        holes,
        original: hasCut ? { rings: [originalRing], areaHa: Number((areaHa + removedAreas[index]).toFixed(2)) } : null,
      },
    };
  });
  if (parts.some(({ areaHa, cutGeometry }) => areaHa <= 0 || (cutGeometry.original?.areaHa ?? areaHa) <= 0)) return invalid;
  return { ok: true, parts };
}

export function applyCutHoleToLot(lot, holeRing, currentHoles = [], savedMultiMap = {}) {
  const result = computeCutGeometry(lot, holeRing, currentHoles, savedMultiMap);
  if (!result.ok) return result;

  const updatedLot = {
    ...lot,
    coordinates: result.coordinates,
    multiCoordinates: result.multiCoordinates,
    originalGeometry: getOriginalLotGeometry({ ...lot, holes: currentHoles }, savedMultiMap),
    originalCoordinates: null,
    areaHa: result.nextAreaHa,
    holes: result.holes,
    latitude: result.latitude,
    longitude: result.longitude,
  };
  return { ...result, updatedLot };
}

export function restoreLotFromHoles(lot, savedMultiMap = {}) {
  const { rings, areaHa } = getOriginalLotGeometry(lot, savedMultiMap);
  if (rings.length === 0) {
    return { ok: false, error: 'Lot has no valid boundary coordinates.' };
  }

  const coordinates = rings[0];
  const updatedLot = {
    ...lot,
    coordinates,
    multiCoordinates: rings.length > 1 ? rings : null,
    originalGeometry: null,
    originalCoordinates: null,
    areaHa: areaHa ?? Number(rings.reduce((sum, ring) => sum + ringAreaHa(ring), 0).toFixed(2)),
    holes: [],
    ...computeCentroidLatLng({ coordinates }),
  };
  return { ok: true, nextAreaHa: updatedLot.areaHa, updatedLot };
}
