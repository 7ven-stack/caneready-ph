import assert from 'node:assert/strict';
import { test } from 'node:test';
import { area, lineString, polygon } from '@turf/turf';
import { splitPolygon } from '../src/utils/splitPolygonEngine.js';
import { parseMillTicket } from '../src/utils/parseMillTicket.js';
import { aggregateYield, classifyYield } from '../src/utils/harvestYield.js';

const outer = [[123, 10], [123.004, 10], [123.004, 10.004], [123, 10.004], [123, 10]];
const hole = [[123.0005, 10.0005], [123.001, 10.0005], [123.001, 10.001], [123.0005, 10.001], [123.0005, 10.0005]];
const verticalCut = (lng) => lineString([[lng, 9.999], [lng, 10.005]]);

test('split keeps the original area and returns two polygons for a bent line', () => {
  const plot = polygon([outer]);
  const cut = lineString([[123.0018, 9.999], [123.003, 10.002], [123.0018, 10.005]]);
  const result = splitPolygon(plot, cut);
  assert.equal(result.ok, true, result.error);
  assert.equal(result.polygons.length, 2);
  assert.ok(Math.abs(result.areasHa[0] + result.areasHa[1] - area(plot) / 10_000) < 0.001);
});

test('split retains a hole in only one piece and rejects cuts through holes', () => {
  const plot = polygon([outer, hole]);
  const result = splitPolygon(plot, verticalCut(123.002));
  assert.equal(result.ok, true, result.error);
  assert.deepEqual(result.polygons.map((piece) => piece.geometry.coordinates.length).sort(), [1, 2]);
  assert.match(splitPolygon(plot, verticalCut(123.0008)).error, /existing holes/);
});

test('split rejects zero crossings, boundary traces, and tiny pieces', () => {
  const plot = polygon([outer]);
  assert.match(splitPolygon(plot, verticalCut(123.01)).error, /exactly twice/);
  assert.match(splitPolygon(plot, verticalCut(123.004)).error, /tracing/);
  assert.match(splitPolygon(plot, verticalCut(123.000001)).error, /at least 0.05 ha/);
});

test('split accepts endpoints on edges, including a vertex and rounded sloped edges', () => {
  const rectangle = polygon([outer]);
  const skewed = polygon([[[123, 10], [123.004, 10.001], [123.003, 10.005], [123, 10.004], [123, 10]]]);
  const cases = [
    [rectangle, [[123.002, 10], [123.002, 10.004]]],
    [rectangle, [[123, 10], [123.004, 10.002]]],
    [rectangle, [[123.002, 9.999], [123.002, 10.004]]],
    [skewed, [[123.0013333333, 10.0003333333], [123.0015, 10.0045]]],
  ];
  for (const [plot, coordinates] of cases) {
    const result = splitPolygon(plot, lineString(coordinates));
    assert.equal(result.ok, true, result.error);
    assert.equal(result.polygons.length, 2);
    assert.ok(Math.abs(result.areasHa[0] + result.areasHa[1] - area(plot) / 10_000) < 0.001);
  }
});

test('split distinguishes a line still being drawn from tracing an edge', () => {
  const plot = polygon([outer]);
  const pending = splitPolygon(plot, lineString([[123.002, 10], [123.002, 10.002]]));
  assert.equal(pending.needsEnd, true);
  const trace = splitPolygon(plot, lineString([[123, 10], [123.002, 10], [123.002, 10.004]]));
  assert.equal(trace.ok, false);
  assert.match(trace.error, /tracing/);
});

const ticketCases = [
  ['NET CANE WT (MT): 24,110\nLKG/TC: 1.60', 24.11, 1.6],
  ['Net Tons\n2l.3O\nSugar yield\nl.5O', 21.3, 1.5],
  ['NET MT 25.50\nlKG/TC 1,65', 25.5, 1.65],
  ['Net 13.4 MT\nYield LKG/TC: 1.52', 13.4, 1.52],
  ['Gross 29.00\nTare 12.20\nLKG/TC 1.40', null, 1.4],
  ['NET: -12.00\nLKG/TC: 31.0', null, null],
];
for (const [index, [text, netTons, lkgTc]] of ticketCases.entries()) {
  test(`mill ticket OCR fixture ${index + 1}`, () => {
    assert.deepEqual(parseMillTicket(text), { netTons, lkgTc });
  });
}

test('yield aggregates tons and area and labels the lot-area fallback', () => {
  const lot = { status: 'Harvest Ongoing', areaHa: 8,
    harvestEntries: [{ areaHa: 1, tonsNetCane: 90 }, { areaHa: 3, tonsNetCane: 150 }] };
  assert.deepEqual(aggregateYield(lot), { tcPerHa: 60, logCount: 2, usesLotArea: false });
  assert.deepEqual(aggregateYield({ ...lot, harvestEntries: [{ areaHa: null, tonsNetCane: 160 }] }),
    { tcPerHa: 20, logCount: 1, usesLotArea: true });
  assert.equal(aggregateYield({ ...lot, status: 'Upcoming' }).tcPerHa, null);
});

test('yield boundaries are inclusive at 50 and 80', () => {
  assert.deepEqual([0, 49.9, 50, 80, 80.1, null].map(classifyYield),
    ['low', 'low', 'average', 'average', 'high', 'noData']);
});
