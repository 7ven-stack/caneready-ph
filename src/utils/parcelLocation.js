import polygonClipping from 'polygon-clipping';
import { pointInRing } from './caneCalculations.js';
import { getLocalProjection, getLotOuterRings } from './cutHoleEngine.js';
import { isVerifiedSavedLot, polygonArea } from './savedLotMatches.js';

const NEIGHBOR_METERS = 250;
const BORDER_METERS = 300;
const KNOWN_HACIENDA_LOCATIONS = Object.freeze({
  'Hda. Hinicayan': { barangay: 'Brgy. E. Lopez', city: 'Silay City' },
});
const fields = ['hacienda', 'barangay', 'city'];
const normalize = (value) => String(value ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
export const haciendaKey = (value) => normalize(value).replace(/^(hacienda|hda)/, '');

function getLocation(lot) {
  if (lot.gisLocationIncomplete) return null;
  const [hacienda, barangay, city] = fields.map((field) => String(lot[field] ?? '').trim());
  if (!hacienda || !barangay || !city) return null;
  const key = [haciendaKey(hacienda), normalize(barangay).replace(/^(barangay|brgy)/, ''), normalize(city)].join('|');
  return { hacienda, barangay, city, key };
}

export function buildHaciendaDirectory(lots) {
  const locations = new Map();
  for (const lot of lots) {
    if (!isVerifiedSavedLot(lot)) continue;
    const location = getLocation(lot);
    if (!location) continue;
    const key = haciendaKey(location.hacienda);
    if (!locations.has(key)) locations.set(key, new Map());
    locations.get(key).set(location.key, location);
  }
  const directory = new Map([...locations].flatMap(([key, entries]) =>
    entries.size === 1 ? [[key, entries.values().next().value]] : []));
  for (const [hacienda, location] of Object.entries(KNOWN_HACIENDA_LOCATIONS)) {
    directory.set(haciendaKey(hacienda), getLocation({ hacienda, ...location }));
  }
  return directory;
}

function bounds(points) {
  return points.reduce(([left, bottom, right, top], [x, y]) =>
    [Math.min(left, x), Math.min(bottom, y), Math.max(right, x), Math.max(top, y)],
  [Infinity, Infinity, -Infinity, -Infinity]);
}

function boundsDistance([left, bottom, right, top], [otherLeft, otherBottom, otherRight, otherTop]) {
  return Math.hypot(Math.max(0, left - otherRight, otherLeft - right),
    Math.max(0, bottom - otherTop, otherBottom - top));
}

function pointSegmentDistance([x, y], [ax, ay], [bx, by]) {
  const dx = bx - ax;
  const dy = by - ay;
  const lengthSq = dx * dx + dy * dy;
  const along = lengthSq ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / lengthSq)) : 0;
  return Math.hypot(x - ax - along * dx, y - ay - along * dy);
}

function cross([ax, ay], [bx, by], [cx, cy]) {
  return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
}

function ringDistance(ring, other) {
  let distance = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    for (let j = 0; j < other.length; j++) {
      const c = other[j];
      const d = other[(j + 1) % other.length];
      if (cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0) return 0;
      distance = Math.min(distance, pointSegmentDistance(a, c, d), pointSegmentDistance(b, c, d),
        pointSegmentDistance(c, a, b), pointSegmentDistance(d, a, b));
      if (!distance) return 0;
    }
  }
  return distance;
}

function getBoundaries(lot) {
  const stored = lot.storedBoundary;
  let storedRing = stored;
  if (typeof stored === 'string') {
    try {
      storedRing = JSON.parse(stored);
    } catch {
      storedRing = null;
    }
  }
  if (!Array.isArray(storedRing) && !lot.storedMultiCoordinates) return [];
  const original = lot.originalGeometry?.rings ?? (lot.originalCoordinates?.length >= 3 ? [lot.originalCoordinates] : null);
  const rings = (original ?? (lot.storedMultiCoordinates ? getLotOuterRings(lot) : [storedRing])).filter(
    (ring) => Array.isArray(ring) && ring.length >= 3 && ring.every((point) =>
      Array.isArray(point) && point.length >= 2 && point.slice(0, 2).every((value) =>
        value != null && value !== '' && Number.isFinite(Number(value))))
  );
  if (rings.length === 1 && isRegistrationPlaceholder(rings[0])) return [];
  return rings.map((ring) => [
    ring, ...(original ? [] : (lot.holes ?? []).filter((hole) => hole?.length >= 3 && pointInRing(hole[0], ring))),
  ]);
}

// Coordinate-only registrations have historically saved a fixed-size square for display.
function isRegistrationPlaceholder(ring) {
  if (ring?.length !== 4) return false;
  const latitudes = new Set(ring.map(([lat]) => Number(lat)));
  const longitudes = new Set(ring.map(([, lng]) => Number(lng)));
  const [south, north] = [...latitudes].sort((a, b) => a - b);
  const [west, east] = [...longitudes].sort((a, b) => a - b);
  return latitudes.size === 2 && longitudes.size === 2 &&
    Math.abs(north - south - 0.0022) <= 0.0000011 && Math.abs(east - west - 0.0022) <= 0.0000011;
}

function overlapArea(boundary, polygon, point) {
  if (!boundary) {
    const [outer, ...holes] = polygon;
    return Number(pointInRing(point, outer) && !holes.some((hole) => pointInRing(point, hole)));
  }
  try {
    return polygonArea(polygonClipping.intersection([boundary], polygon));
  } catch {
    return 0;
  }
}

export function matchParcelLocation(lots, boundary, point) {
  const { toXY } = getLocalProjection(...point);
  const subject = (boundary ?? [point]).map(toXY);
  const subjectBounds = bounds(subject);
  const candidates = new Map();
  let unverifiedNearby = false;
  let neighbors = 0;
  let farthestNeighbor = 0;

  for (const lot of lots) {
    if (!isVerifiedSavedLot(lot)) continue;
    const polygons = getBoundaries(lot);
    if (!polygons.length) {
      const marker = [lot.latitude, lot.longitude];
      if (marker.every((value) => value != null && value !== '' && Number.isFinite(Number(value)))) {
        const markerXY = toXY(marker);
        if (boundsDistance(subjectBounds, bounds([markerXY])) <= BORDER_METERS &&
          ((boundary && pointInRing(marker, boundary)) || ringDistance(subject, [markerXY]) <= BORDER_METERS)) {
          unverifiedNearby = true;
        }
      }
      continue;
    }

    let distance = Infinity;
    let overlap = 0;
    for (const polygon of polygons) {
      const projected = polygon.map((ring) => ring.map(toXY));
      if (boundsDistance(subjectBounds, bounds(projected[0])) > BORDER_METERS) continue;
      const sharedArea = overlapArea(boundary, polygon, point);
      overlap += sharedArea;
      distance = sharedArea > 0 ? 0 : Math.min(distance, ...projected.map((ring) => ringDistance(subject, ring)));
    }
    if (distance > BORDER_METERS) continue;
    const location = getLocation(lot);
    if (!location) {
      unverifiedNearby = true;
      continue;
    }
    const candidate = { ...location, distance, overlap, lotId: String(lot.id) };
    const existing = candidates.get(location.key);
    if (!existing || compareCandidates(candidate, existing) < 0) candidates.set(location.key, candidate);
    if (distance <= NEIGHBOR_METERS) {
      neighbors++;
      farthestNeighbor = Math.max(farthestNeighbor, distance);
    }
  }

  const ranked = [...candidates.values()].sort(compareCandidates);
  if (ranked.length > 1) return { tier: 'border', candidates: ranked.slice(0, 3) };
  if (unverifiedNearby) return { tier: 'unverified', candidates: [] };
  if (ranked[0]?.overlap > 0) return { tier: 'exact', candidates: ranked };
  if (ranked[0]?.distance <= NEIGHBOR_METERS) {
    return { tier: neighbors > 1 ? 'consensus' : 'nearest', candidates: ranked, farthestNeighbor };
  }
  return { tier: ranked.length ? 'unverified' : 'external', candidates: [] };
}

function compareCandidates(first, second) {
  return first.distance - second.distance || second.overlap - first.overlap ||
    first.key.localeCompare(second.key, 'en') || first.lotId.localeCompare(second.lotId, 'en');
}
