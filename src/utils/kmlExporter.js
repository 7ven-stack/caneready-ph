import { validateMapCoordinate } from './mapImportLimits.js';

const XML_ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;' };

function xmlText(value) {
  return String(value ?? '')
    .replace(/[^\u0009\u000A\u000D\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '')
    .replace(/[&<>]/g, (character) => XML_ENTITIES[character]);
}

function kmlCoordinate([lat, lng]) {
  const latitude = typeof lat === 'string' && lat.trim() ? Number(lat) : lat;
  const longitude = typeof lng === 'string' && lng.trim() ? Number(lng) : lng;
  validateMapCoordinate(longitude, latitude);
  return [longitude, latitude];
}

function boundaryXml(ring, isHole = false) {
  if (!Array.isArray(ring) || ring.length < 3) {
    throw new Error('A parcel boundary needs at least three distinct coordinates.');
  }
  const coordinates = ring.map(kmlCoordinate);
  const [firstLng, firstLat] = coordinates[0];
  const [lastLng, lastLat] = coordinates.at(-1);
  if (firstLng === lastLng && firstLat === lastLat) coordinates.pop();

  if (new Set(coordinates.map((point) => point.join(','))).size < 3) {
    throw new Error('A parcel boundary needs at least three distinct coordinates.');
  }

  const signedArea = coordinates.reduce((area, [lng, lat], index) => {
    const [nextLng, nextLat] = coordinates[(index + 1) % coordinates.length];
    return area + (lng - firstLng) * (nextLat - firstLat) - (nextLng - firstLng) * (lat - firstLat);
  }, 0);
  if (Math.abs(signedArea) < 1e-20) throw new Error('A parcel boundary has no area.');
  if ((signedArea > 0) === isHole) coordinates.reverse();

  const tuples = [...coordinates, coordinates[0]].map((point) => point.join(',')).join(' ');
  const tag = isHole ? 'innerBoundaryIs' : 'outerBoundaryIs';
  return `<${tag}><LinearRing><coordinates>${tuples}</coordinates></LinearRing></${tag}>`;
}

export function serializeKml(features) {
  const folders = new Map();
  for (const { name, folder, point, polygons } of features) {
    let geometry;
    if (point) {
      geometry = `<Point><coordinates>${kmlCoordinate(point).join(',')}</coordinates></Point>`;
    } else {
      const parts = polygons.map(([outer, ...holes]) =>
        `<Polygon>${boundaryXml(outer)}${holes.map((hole) => boundaryXml(hole, true)).join('')}</Polygon>`
      );
      geometry = parts.length > 1 ? `<MultiGeometry>${parts.join('')}</MultiGeometry>` : parts[0];
    }
    const placemark = `<Placemark><name>${xmlText(name)}</name>${geometry}</Placemark>`;
    const placemarks = folders.get(folder) ?? [];
    placemarks.push(placemark);
    folders.set(folder, placemarks);
  }
  const content = Array.from(folders, ([folder, placemarks]) =>
    `<Folder><name>${xmlText(folder)}</name>\n${placemarks.join('\n')}\n</Folder>`
  ).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>CaneReadyPH map features</name>\n${content}\n</Document></kml>`;
}

export function downloadKml(features, filename) {
  const blob = new Blob([serializeKml(features)], { type: 'application/vnd.google-earth.kml+xml' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
