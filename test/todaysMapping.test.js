import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  getTodaysMapping,
  isValidHarvestDay,
  shiftHarvestDay,
} from '../src/utils/todaysMapping.js';

test('daily mapping follows midnight in Philippine time and orders newest first', () => {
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
  assert.deepEqual(summary.mappedLots.map(({ id }) => id), ['last-second', 'at-midnight']);
});

test('daily totals deduplicate planters and highlight only saved boundaries', () => {
  const allToday = (lot) => ({ ...lot, createdAt: '2026-11-17T02:00:00Z' });
  const lots = [
    { id: 'saved', planter: 'Jamie Cruz', areaHa: 2.75, hasMappedBoundary: true },
    { id: 'no-boundary', planter: ' jamie  cruz. ', areaHa: 1.5, coordinates: [[1, 1], [1, 2], [2, 2]] },
    { id: 'merged', planter: 'Alex Uy', areaHa: 0.5, hasMappedBoundary: true },
  ].map(allToday);
  const summary = getTodaysMapping(lots, '2026-11-17');
  assert.equal(summary.totalHa, 4.75);
  assert.equal(summary.lotCount, 3);
  assert.equal(summary.planterCount, 2);
  assert.deepEqual(summary.mappedLots.map(({ id }) => id), ['merged', 'saved']);
});

test('isValidHarvestDay and shiftHarvestDay handle month boundaries and invalid inputs', () => {
  assert.equal(isValidHarvestDay('2026-02-28'), true);
  assert.equal(isValidHarvestDay('2026-02-29'), false);
  assert.equal(isValidHarvestDay('not-a-date'), false);
  assert.equal(shiftHarvestDay('2026-02-28', 1), '2026-03-01');
  assert.equal(shiftHarvestDay('2026-03-01', -1), '2026-02-28');
  assert.equal(shiftHarvestDay('invalid', 1), 'invalid');
});
