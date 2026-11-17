import polygonClipping from 'polygon-clipping';
import { pointInRing } from './caneCalculations.js';
import { getLotOuterRings } from './cutHoleEngine.js';

export function isVerifiedSavedLot(lot) {
  return Boolean(lot?.id && lot.rowVersion && !lot.pendingSync);
}

function ringArea(ring) {
  const [originLat, originLng] = ring[0];
  return Math.abs(ring.reduce((sum, [lat, lng], index) => {
    const [nextLat, nextLng] = ring[(index + 1) % ring.length];
    return sum + (lat - originLat) * (nextLng - originLng) - (nextLat - originLat) * (lng - originLng);
  }, 0)) / 2;
}

export function polygonArea(polygons) {
  return polygons.reduce((sum, [outer, ...holes]) => sum + ringArea(outer) - holes.reduce((area, hole) => area + ringArea(hole), 0), 0);
}

export function findSavedLotMatches(lots, boundary, point) {
  const drawn = boundary?.length >= 3 ? [[boundary]] : null;
  if (!drawn && !point?.every(Number.isFinite)) return [];
  const drawnArea = drawn ? polygonArea(drawn) : 0;
  const matches = [];
  for (const lot of lots) {
    if (!isVerifiedSavedLot(lot) || !(lot.storedBoundary || lot.storedMultiCoordinates)) continue;
    const polygons = getLotOuterRings(lot).map((ring) => [
      ring, ...(lot.holes ?? []).filter((hole) => pointInRing(hole[0], ring)),
    ]);
    if (!polygons.length) continue;
    if (drawn) {
      let overlap;
      try {
        overlap = polygonArea(polygonClipping.intersection(drawn, polygons));
      } catch {
        continue;
      }
      if (overlap <= 1e-12) continue;
      const savedArea = polygonArea(polygons);
      const exact = drawnArea + savedArea - 2 * overlap <= Math.max(drawnArea, savedArea) * 0.001;
      matches.push({ lot, exact });
    } else if (polygons.some(([outer, ...holes]) =>
      pointInRing(point, outer) && !holes.some((hole) => pointInRing(point, hole)))) {
      matches.push({ lot, exact: false });
    }
  }
  return matches.sort((first, second) => Number(second.exact) - Number(first.exact));
}
