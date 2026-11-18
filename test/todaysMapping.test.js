import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getTodaysMapping } from '../src/utils/todaysMapping.js';

test('daily mapping follows midnight in Philippine time', () => {
  const lots = [
    { id: 'prior-day', createdAt: '2026-11-16T15:59:59Z', areaHa: 2 },
    { id: 'at-midnight', createdAt: '2026-11-16T16:00:00Z', areaHa: 1, hasMappedBoundary: true },
    { id: 'last-second', createdAt: '2026-11-17T15:59:59Z', areaHa: 1.25, hasMappedBoundary: true },
    { id: 'next-day', createdAt: '2026-11-17T16:00:00Z', areaHa: 3 },
    { id: 'pending', areaHa: 7 },
    { id: 'invalid-date', createdAt: 'unknown', areaHa: 5 },
  ];
  const summary = getTodaysMapping(lots, '2026-11-17');
  assert.equal(summary.totalHa, 2.25);
  assert.equal(summary.lotCount, 2);
  assert.deepEqual(summary.mappedLots.map(({ id }) => id), ['at-midnight', 'last-second']);
});

test('daily totals group repeated planters and highlight only saved boundaries', () => {
  const allToday = (lot) => ({ ...lot, createdAt: '2026-11-17T02:00:00Z' });
  const lots = [
    { id: 'saved', planter: 'Jamie Cruz', areaHa: 2.75, hasMappedBoundary: true },
    { id: 'no-boundary', planter: ' jamie  cruz. ', areaHa: 1.5, coordinates: [[1, 1], [1, 2], [2, 2]] },
    { id: 'merged', planter: 'Alex Uy', areaHa: 0.5, hasMappedBoundary: true },
  ].map(allToday);
  const summary = getTodaysMapping(lots, '2026-11-17');
  assert.equal(summary.totalHa, 4.75);
  assert.deepEqual(summary.planters.map(({ name, lotCount, areaHa }) => [name, lotCount, areaHa]), [
    ['Alex Uy', 1, 0.5], ['Jamie Cruz', 2, 4.25],
  ]);
  assert.deepEqual(summary.mappedLots.map(({ id }) => id), ['saved', 'merged']);
});
