export const MAX_IMPORT_BYTES = 10 * 1024 * 1024;
export const MAX_IMPORT_FEATURES = 1000;
export const MAX_IMPORT_VERTICES = 100000;

export function validateMapImportFile(file) {
  if (!Number.isFinite(file?.size) || file.size <= 0 || file.size > MAX_IMPORT_BYTES) {
    throw new Error('Choose a nonempty map file no larger than 10 MiB.');
  }
}

export function createMapImportBudget() {
  let featureCount = 0;
  let vertexCount = 0;
  return {
    addFeatures(count) {
      featureCount += count;
      if (featureCount > MAX_IMPORT_FEATURES) throw new Error('This file contains too many map features (limit: 1,000).');
    },
    addVertices(count) {
      vertexCount += count;
      if (vertexCount > MAX_IMPORT_VERTICES) throw new Error('This file contains too many coordinates (limit: 100,000).');
    },
  };
}

export function validateMapCoordinate(lng, lat) {
  if (!Number.isFinite(lng) || !Number.isFinite(lat) || Math.abs(lng) > 180 || Math.abs(lat) > 90) {
    throw new Error('This file contains an invalid latitude or longitude.');
  }
}

export function validateGeoJsonFeatures(geo, budget = createMapImportBudget()) {
  const features = geo?.type === 'FeatureCollection' ? geo.features : geo?.type === 'Feature' ? [geo] : null;
  if (!Array.isArray(features)) throw new Error('Expected a GeoJSON Feature or FeatureCollection.');
  budget.addFeatures(features.length);
  for (const feature of features) {
    const geometry = feature?.geometry;
    const polygons = geometry?.type === 'Polygon'
      ? [geometry.coordinates]
      : geometry?.type === 'MultiPolygon' ? geometry.coordinates : null;
    if (feature?.type !== 'Feature' || !Array.isArray(polygons) || polygons.length === 0) {
      throw new Error('Only GeoJSON Polygon and MultiPolygon features are supported.');
    }
    budget.addFeatures(polygons.length - 1);
    for (const polygon of polygons) {
      if (!Array.isArray(polygon) || polygon.length !== 1 || !Array.isArray(polygon[0]) || polygon[0].length < 3) {
        throw new Error('Each polygon must have one valid outer ring. Interior rings are unsupported.');
      }
      const ring = polygon[0];
      budget.addVertices(ring.length);
      for (const point of ring) {
        if (!Array.isArray(point)) throw new Error('Invalid GeoJSON coordinate.');
        validateMapCoordinate(point[0], point[1]);
      }
    }
  }
  return features;
}
