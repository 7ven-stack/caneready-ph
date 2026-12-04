import {
  createMapImportBudget,
  validateGeoJsonFeatures,
  validateMapCoordinate,
  validateMapImportFile,
} from './mapImportLimits.js';
import { downloadKml } from './kmlExporter.js';
import {
  computePlantingFieldAreaHa,
  computePlantingFieldCentroid,
} from './plantingCalculations.js';

function getDirectChildText(node, localName) {
  for (const child of node.children || []) {
    if (child.localName === localName) return (child.textContent || '').trim();
  }
  return '';
}

function parseKmlCoordString(rawText, budget) {
  const tokens = String(rawText || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (tokens.length < 3) return null;
  budget.addVertices(tokens.length);

  const ring = [];
  for (const token of tokens) {
    const parts = token.split(',');
    if (parts.length < 2) continue;
    const lng = Number(parts[0]);
    const lat = Number(parts[1]);
    validateMapCoordinate(lng, lat);
    // KML coordinates are [lng, lat(, alt)]; Leaflet rings use [lat, lng].
    ring.push([Number(lat.toFixed(6)), Number(lng.toFixed(6))]);
  }
  if (ring.length > 3) {
    const first = ring[0];
    const last = ring[ring.length - 1];
    if (Math.abs(first[0] - last[0]) < 1e-7 && Math.abs(first[1] - last[1]) < 1e-7) {
      ring.pop();
    }
  }
  return ring.length >= 3 ? ring : null;
}

function parseKmlDocument(xmlText, fileName = 'Imported KML') {
  if (/<!DOCTYPE/i.test(xmlText)) {
    throw new Error('KML document type declarations are unsupported.');
  }
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'application/xml');
  if (doc.querySelector('parsererror')) {
    throw new Error('Invalid KML XML structure.');
  }

  const budget = createMapImportBudget();
  const defaultFolder = fileName.replace(/\.kml$/i, '') || 'Imported KML';
  const batchStamp = Date.now().toString(36);
  const features = [];
  let counter = 1;

  const walk = (node, folderName, depth = 0) => {
    if (depth > 32) throw new Error('This KML contains too many nested folders.');
    for (const child of node.children || []) {
      const tag = child.localName;
      if (tag === 'Document' || tag === 'kml') {
        const docName = getDirectChildText(child, 'name') || folderName;
        walk(child, docName, depth + 1);
      } else if (tag === 'Folder') {
        const nextFolder = getDirectChildText(child, 'name') || folderName;
        walk(child, nextFolder, depth + 1);
      } else if (tag === 'Placemark') {
        const name = getDirectChildText(child, 'name') || `KML Field ${counter}`;
        const polygons = Array.from(child.getElementsByTagName('*')).filter(
          (el) => el.localName === 'Polygon'
        );
        if (polygons.length === 0) continue;

        const rings = [];
        for (const poly of polygons) {
          const outerEl = Array.from(poly.getElementsByTagName('*')).find(
            (el) => el.localName === 'outerBoundaryIs'
          );
          const coordEl = outerEl
            ? Array.from(outerEl.getElementsByTagName('*')).find(
                (el) => el.localName === 'coordinates'
              )
            : Array.from(poly.getElementsByTagName('*')).find(
                (el) => el.localName === 'coordinates'
              );
          if (!coordEl) continue;
          const ring = parseKmlCoordString(coordEl.textContent, budget);
          if (ring) rings.push(ring);
        }
        if (rings.length === 0) continue;

        budget.addFeatures(1);
        const primaryRing = rings[0];
        const multiCoordinates = rings.length > 1 ? rings : null;
        const areaHa = computePlantingFieldAreaHa(primaryRing, multiCoordinates);
        const centroid = computePlantingFieldCentroid(primaryRing);
        features.push({
          id: `PKML-${batchStamp}-${counter++}`,
          name,
          folder: folderName || defaultFolder,
          coordinates: primaryRing,
          multiCoordinates,
          areaHa,
          latitude: centroid.latitude,
          longitude: centroid.longitude,
        });
      }
    }
  };

  walk(doc, defaultFolder, 0);
  if (features.length === 0) {
    throw new Error('No polygon placemarks were found in this KML file.');
  }
  return features;
}

function parseGeoJsonDocument(jsonText, fileName = 'Imported GeoJSON') {
  let parsed;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('Invalid GeoJSON file.');
  }
  const budget = createMapImportBudget();
  const rawFeatures = validateGeoJsonFeatures(parsed, budget);
  const folder = fileName.replace(/\.(geo)?json$/i, '') || 'Imported GeoJSON';
  const batchStamp = Date.now().toString(36);
  const features = [];
  let counter = 1;

  for (const feature of rawFeatures) {
    const props = feature.properties || {};
    const name =
      String(props.planterName || props.planter || props.name || props.Name || '').trim() ||
      `GeoJSON Field ${counter}`;
    const featFolder = String(props.hacienda || props.folder || folder).trim() || folder;
    const geom = feature.geometry;
    const rawPolygons =
      geom.type === 'Polygon' ? [geom.coordinates] : geom.coordinates;

    const rings = rawPolygons
      .map((poly) => {
        // GeoJSON coordinates are [lng, lat]; convert explicitly to Leaflet [lat, lng].
        const open = poly[0].map(([lng, lat]) => [
          Number(Number(lat).toFixed(6)),
          Number(Number(lng).toFixed(6)),
        ]);
        if (open.length > 3) {
          const first = open[0];
          const last = open[open.length - 1];
          if (Math.abs(first[0] - last[0]) < 1e-7 && Math.abs(first[1] - last[1]) < 1e-7) {
            open.pop();
          }
        }
        return open.length >= 3 ? open : null;
      })
      .filter(Boolean);

    if (rings.length === 0) continue;
    const primaryRing = rings[0];
    const multiCoordinates = rings.length > 1 ? rings : null;
    const areaHa = computePlantingFieldAreaHa(primaryRing, multiCoordinates);
    const centroid = computePlantingFieldCentroid(primaryRing);
    features.push({
      id: `PGEO-${batchStamp}-${counter++}`,
      name,
      folder: featFolder,
      coordinates: primaryRing,
      multiCoordinates,
      areaHa,
      latitude: centroid.latitude,
      longitude: centroid.longitude,
      variety: String(props.variety || '').trim(),
      barangay: String(props.barangay || '').trim(),
      city: String(props.city || '').trim(),
      plantingDate: String(props.plantingDate || props.planting_date || '').trim(),
      notes: String(props.notes || '').trim(),
    });
  }

  if (features.length === 0) {
    throw new Error('No valid polygon features were found in this GeoJSON file.');
  }
  return features;
}

export async function parsePlantingImportFile(file) {
  validateMapImportFile(file);
  const text = await file.text();
  const lower = String(file.name || '').toLowerCase();
  if (lower.endsWith('.geojson') || lower.endsWith('.json') || text.trim().startsWith('{')) {
    return parseGeoJsonDocument(text, file.name);
  }
  return parseKmlDocument(text, file.name);
}

function getRingsForField(field) {
  if (Array.isArray(field?.multiCoordinates) && field.multiCoordinates.length > 0) {
    return field.multiCoordinates.filter((r) => Array.isArray(r) && r.length >= 3);
  }
  if (Array.isArray(field?.coordinates) && field.coordinates.length >= 3) {
    return [field.coordinates];
  }
  return [];
}

function isPointInRing(point, ring) {
  const [y, x] = point;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [yi, xi] = ring[i];
    const [yj, xj] = ring[j];
    const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function exportPlantingFieldsToKml({ fields = [], importedFeatures = [], projectName = 'planting-project' }) {
  const kmlFeatures = [];

  for (const field of fields) {
    const rings = getRingsForField(field);
    if (rings.length === 0) continue;
    const holes = Array.isArray(field.holes)
      ? field.holes.filter((h) => Array.isArray(h) && h.length >= 3)
      : [];
    const polygons = rings.map((outer) => {
      const ownedHoles = holes.filter((hole) =>
        hole.some((pt) => isPointInRing(pt, outer))
      );
      return [outer, ...ownedHoles];
    });
    const labelParts = [
      field.planterName || field.variety || 'Planting Field',
      field.areaHa ? `${Number(field.areaHa).toFixed(2)} ha` : '',
    ].filter(Boolean);
    kmlFeatures.push({
      name: labelParts.join(' — '),
      folder: String(field.hacienda || '').trim() || 'Planting Fields',
      polygons,
    });
  }

  for (const feat of importedFeatures) {
    const rings = getRingsForField(feat);
    if (rings.length === 0) continue;
    kmlFeatures.push({
      name: feat.name || 'Imported Field',
      folder: `Imported KML / ${feat.folder || 'Default'}`,
      polygons: rings.map((outer) => [outer]),
    });
  }

  if (kmlFeatures.length === 0) {
    throw new Error('No planting fields or imported KML features are available to export.');
  }

  const slug = String(projectName || 'planting-project')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'planting-project';
  const dateStamp = new Date().toISOString().slice(0, 10);
  downloadKml(kmlFeatures, `${slug}-${dateStamp}.kml`);
  return kmlFeatures.length;
}

