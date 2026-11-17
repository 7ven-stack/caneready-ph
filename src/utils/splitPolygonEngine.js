import {
  along, area, booleanPointInPolygon, booleanValid, featureCollection, kinks, length,
  lineIntersect, lineOverlap, lineSplit, lineString, multiPoint, polygon, polygonize, polygonToLine, truncate,
} from '@turf/turf';

const fail = (error) => ({ ok: false, polygons: [], error });
const samePoint = (a, b) => a[0] === b[0] && a[1] === b[1];
const round = (feature) => truncate(feature, { precision: 7, coordinates: 2 });

export function parcelRingsToGeoJSON(rings) {
  return polygon(rings.map((ring) => {
    const coordinates = ring.map(([lat, lng]) => [Number(lng), Number(lat)]);
    return samePoint(coordinates[0], coordinates.at(-1)) ? coordinates : [...coordinates, coordinates[0]];
  }));
}

function segmentPosition(point, start, end) {
  const dx = end[0] - start[0];
  const dy = end[1] - start[1];
  const t = dx || dy ? Math.min(1, Math.max(0, ((point[0] - start[0]) * dx + (point[1] - start[1]) * dy) / (dx ** 2 + dy ** 2))) : 0;
  return { t, distance: (point[0] - start[0] - t * dx) ** 2 + (point[1] - start[1] - t * dy) ** 2 };
}

function nodeLine(line, crossings) {
  const segments = lineSplit(line, multiPoint(crossings.map(({ geometry }) => geometry.coordinates))).features.map(round);
  if (crossings.every(({ geometry }) =>
    segments.filter(({ geometry: { coordinates } }) =>
      samePoint(coordinates[0], geometry.coordinates) || samePoint(coordinates.at(-1), geometry.coordinates)).length >= 2)) {
    return segments;
  }

  // Rounded intersections can land just off a segment. Insert the shared nodes explicitly.
  const coordinates = line.geometry.coordinates;
  const stops = crossings.map(({ geometry: { coordinates: point } }) => {
    let best = { distance: Infinity };
    for (let index = 0; index < coordinates.length - 1; index++) {
      const candidate = segmentPosition(point, coordinates[index], coordinates[index + 1]);
      if (candidate.distance < best.distance) best = { ...candidate, index };
    }
    return { ...best, point };
  });
  const result = [];
  let path = [coordinates[0]];
  for (let index = 0; index < coordinates.length - 1; index++) {
    const next = stops.filter((stop) => stop.index === index).sort((a, b) => a.t - b.t);
    for (const { point } of next) {
      if (!samePoint(path.at(-1), point)) path.push(point);
      if (path.length > 1) result.push(lineString(path));
      path = [point];
    }
    if (!samePoint(path.at(-1), coordinates[index + 1])) path.push(coordinates[index + 1]);
  }
  if (path.length > 1) result.push(lineString(path));
  return result;
}

export function splitPolygon(plot, cutLine, { minAreaHa = 0.05 } = {}) {
  try {
    const source = round(plot);
    const cut = round(cutLine);
    if (source.geometry.type !== 'Polygon' || !booleanValid(source) || kinks(source).features.length) {
      return fail('Select a single lot with a valid boundary.');
    }
    if (cut.geometry.type !== 'LineString' || cut.geometry.coordinates.length < 2 || kinks(cut).features.length) {
      return fail('Draw one line without loops or crossings.');
    }
    const [outerRing, ...holes] = source.geometry.coordinates;
    const outer = polygonToLine(polygon([outerRing]));
    const cutCoordinates = cut.geometry.coordinates;
    if ([cutCoordinates[0], cutCoordinates.at(-1)].some((point) => booleanPointInPolygon(point, polygon([outerRing])))) {
      return fail('Start and finish the line outside the lot boundary.');
    }
    if (lineOverlap(outer, cut).features.length) return fail('Cross the boundary without tracing along it.');
    if (holes.some((hole) => lineIntersect(lineString(hole), cut).features.length || lineOverlap(lineString(hole), cut).features.length)) {
      return fail('Draw the split around existing holes so each hole stays in one piece.');
    }
    const crossings = [...new Map(lineIntersect(outer, cut).features.map((feature) => {
      const point = round(feature);
      return [point.geometry.coordinates.join(','), point];
    })).values()];
    if (crossings.length !== 2) return fail('The line must cross the outside boundary exactly twice.');

    const innerSegments = nodeLine(cut, crossings).filter((segment) =>
      booleanPointInPolygon(along(segment, length(segment) / 2), source, { ignoreBoundary: true }));
    if (innerSegments.length !== 1) return fail('Draw one continuous line through the lot.');
    const faces = polygonize(featureCollection([...nodeLine(outer, crossings), ...innerSegments])).features;
    if (faces.length !== 2) return fail('The line did not form two closed plots. Try extending it beyond both edges.');

    const assigned = new Set();
    const polygons = faces.map((face) => {
      const faceHoles = holes.filter((hole, index) => {
        if (!booleanPointInPolygon(hole[0], face, { ignoreBoundary: true })) return false;
        assigned.add(index);
        return true;
      });
      return polygon([face.geometry.coordinates[0], ...faceHoles]);
    }).sort((a, b) => area(b) - area(a));
    const sourceArea = area(source);
    const areasHa = polygons.map((piece) => area(piece) / 10_000);
    const sum = areasHa.reduce((total, value) => total + value, 0) * 10_000;
    if (assigned.size !== holes.length || polygons.some((piece) => !booleanValid(piece)) ||
      !sourceArea || Math.abs(sum - sourceArea) / sourceArea > 0.005) {
      return fail('The resulting shapes did not preserve the original lot area.');
    }
    if (areasHa.some((value) => value < minAreaHa)) return fail(`Each resulting plot must be at least ${minAreaHa} ha.`);
    return { ok: true, polygons, areasHa, error: null };
  } catch {
    return fail('The boundary or split line could not be processed.');
  }
}
