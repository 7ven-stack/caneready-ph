import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import {
  createMapImportBudget, MAX_IMPORT_BYTES, MAX_IMPORT_FEATURES, MAX_IMPORT_VERTICES,
  validateGeoJsonFeatures, validateMapImportFile,
} from '../src/utils/mapImportLimits.js';

test('file limit is inclusive and checked before the map reads the file', async () => {
  assert.doesNotThrow(() => validateMapImportFile({ size: MAX_IMPORT_BYTES }));
  assert.throws(() => validateMapImportFile({ size: MAX_IMPORT_BYTES + 1 }), /10 MiB/);
  const map = await readFile(new URL('../src/components/ParcelMapView.jsx', import.meta.url), 'utf8');
  const upload = map.slice(map.indexOf('const handleKmlOrGeoJsonUpload'), map.indexOf('const handleStartEditLot'));
  assert.match(upload, /validateMapImportFile\(file\)[\s\S]*return;[\s\S]*reader\.readAsText\(file\)/);
});

test('feature and vertex counts reject one above their configured boundaries', () => {
  const budget = createMapImportBudget();
  budget.addFeatures(MAX_IMPORT_FEATURES);
  budget.addVertices(MAX_IMPORT_VERTICES);
  assert.throws(() => budget.addFeatures(1), /too many map features/);
  assert.throws(() => budget.addVertices(1), /too many coordinates/);
});

test('valid GeoJSON polygons are preserved and invalid geometry fails before rendering', () => {
  const ring = [[123, 10], [124, 10], [124, 11], [123, 10]];
  const valid = { type: 'Feature', geometry: { type: 'Polygon', coordinates: [ring] } };
  assert.deepEqual(validateGeoJsonFeatures(valid), [valid]);
  assert.throws(() => validateGeoJsonFeatures({ ...valid, geometry: { type: 'LineString', coordinates: ring } }), /Polygon/);
  assert.throws(() => validateGeoJsonFeatures({
    ...valid, geometry: { type: 'Polygon', coordinates: [[[181, 10], ...ring]] },
  }), /latitude or longitude/);
});
