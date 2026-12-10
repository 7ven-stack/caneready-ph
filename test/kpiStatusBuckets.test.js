import test from 'node:test';
import assert from 'node:assert/strict';
import {
  KPI_STATUS_BUCKETS,
  evaluateLotMetrics,
  getKpiStatusBucket,
  sumParcelAreaHa,
} from '../src/utils/caneCalculations.js';
import {
  STATUS_LEGEND_ITEMS,
  getStatusColors,
  summarizeMapLegend,
} from '../src/utils/statusColors.js';

const REF_DATE = new Date('2026-12-07T12:00:00+08:00');

function makeLot(overrides = {}) {
  return evaluateLotMetrics({
    id: 'LOT-TEST',
    planter: 'Sample Planter',
    hacienda: 'Hda. Test',
    areaHa: 10,
    plannedHarvestDate: null,
    harvestEntries: [],
    ...overrides,
  }, REF_DATE);
}

test('getKpiStatusBucket classifies every one of the 7 KPI buckets accurately', () => {
  // 1. Partially Harvested (ongoing with partial cut > 0%)
  const partialOngoing = makeLot({
    id: 'L1',
    areaHa: 22.55,
    plannedHarvestDate: '2026-12-01',
    harvestEntries: [{ id: 'c1', date: '2026-12-02', areaHa: 6.2 }],
  });
  assert.equal(getKpiStatusBucket(partialOngoing), 'Partially Harvested');

  // 2a. Ongoing — overdue unharvested (0% cut)
  const overdueUnharvested = makeLot({
    id: 'L2A',
    areaHa: 12.5,
    plannedHarvestDate: '2026-11-30',
  });
  assert.equal(overdueUnharvested.status, 'Harvest Ongoing');
  assert.equal(getKpiStatusBucket(overdueUnharvested), 'Harvest Ongoing');

  // 2b. Ongoing — due today unharvested (0% cut)
  const dueTodayUnharvested = makeLot({
    id: 'L2B',
    areaHa: 8.25,
    plannedHarvestDate: '2026-12-07',
  });
  assert.equal(dueTodayUnharvested.status, 'Harvest Ongoing');
  assert.equal(getKpiStatusBucket(dueTodayUnharvested), 'Harvest Ongoing');

  // 3. Harvest Due (1-7 days ahead, not started)
  const dueSoon = makeLot({
    id: 'L3',
    areaHa: 5.41,
    plannedHarvestDate: '2026-12-10',
  });
  assert.equal(getKpiStatusBucket(dueSoon), 'Harvest Due');

  // 4. Upcoming (8-30 days ahead)
  const upcoming = makeLot({
    id: 'L4',
    areaHa: 14.0,
    plannedHarvestDate: '2026-12-25',
  });
  assert.equal(getKpiStatusBucket(upcoming), 'Upcoming');

  // 5. Planned Later (>30 days ahead)
  const plannedLater = makeLot({
    id: 'L5',
    areaHa: 19.8,
    plannedHarvestDate: '2027-02-01',
  });
  assert.equal(getKpiStatusBucket(plannedLater), 'Planned Later');

  // 6a. Fully Harvested via 100% cut
  const fullyCut = makeLot({
    id: 'L6A',
    areaHa: 9.0,
    plannedHarvestDate: '2026-11-15',
    harvestEntries: [{ id: 'c2', date: '2026-11-20', areaHa: 9.0 }],
  });
  assert.equal(getKpiStatusBucket(fullyCut), 'Fully Harvested');

  // 6b. Fully Harvested via manual completed override (even with <100% cut)
  const manualCompleted = makeLot({
    id: 'L6B',
    areaHa: 11.2,
    plannedHarvestDate: '2026-11-10',
    harvestEntries: [{ id: 'c3', date: '2026-11-12', areaHa: 4.0 }],
    harvestOngoing: {
      override: 'completed',
      startedDate: '2026-11-10',
      recordedAt: '2026-12-01T08:00:00Z',
    },
  });
  assert.equal(getKpiStatusBucket(manualCompleted), 'Fully Harvested');

  // 7. No Date Set (unharvested, no planned date)
  const noDate = makeLot({
    id: 'L7',
    areaHa: 6.75,
    plannedHarvestDate: null,
  });
  assert.equal(getKpiStatusBucket(noDate), 'No Date Set');
});

test('mixed fixture bucket counts and hectares sum strictly to total lots and total ha', () => {
  const fixture = [
    makeLot({ id: 'F1', areaHa: 22.55, plannedHarvestDate: '2026-12-01', harvestEntries: [{ id: 'e1', date: '2026-12-02', areaHa: 6.2 }] }),
    makeLot({ id: 'F2', areaHa: 15.0, plannedHarvestDate: '2026-11-20' }), // overdue, 0% cut -> Harvest Ongoing
    makeLot({ id: 'F3', areaHa: 7.5, plannedHarvestDate: '2026-12-07' }),  // due today, 0% cut -> Harvest Ongoing
    makeLot({ id: 'F4', areaHa: 5.41, plannedHarvestDate: '2026-12-12' }), // Harvest Due
    makeLot({ id: 'F5', areaHa: 11.1, plannedHarvestDate: '2026-12-20' }), // Upcoming
    makeLot({ id: 'F6', areaHa: 25.3, plannedHarvestDate: '2027-01-25' }), // Planned Later
    makeLot({ id: 'F7', areaHa: 10.0, plannedHarvestDate: '2026-10-10', harvestEntries: [{ id: 'e2', date: '2026-10-15', areaHa: 10.0 }] }), // Fully Harvested
    makeLot({ id: 'F8', areaHa: 8.4, plannedHarvestDate: '2026-10-05', harvestOngoing: { override: 'completed', startedDate: '2026-10-05', recordedAt: '2026-10-08T00:00:00Z' } }), // Manual complete
    makeLot({ id: 'F9', areaHa: 4.25, plannedHarvestDate: null }),         // No Date Set
    makeLot({ id: 'F10', areaHa: 0, plannedHarvestDate: null }),           // 0 ha No Date Set still counted in 1 bucket
  ];

  const counts = Object.fromEntries(KPI_STATUS_BUCKETS.map((key) => [key, 0]));
  const areaByBucket = Object.fromEntries(KPI_STATUS_BUCKETS.map((key) => [key, []]));

  for (const lot of fixture) {
    const bucket = getKpiStatusBucket(lot);
    assert.ok(KPI_STATUS_BUCKETS.includes(bucket), `Unexpected bucket: ${bucket}`);
    counts[bucket] += 1;
    areaByBucket[bucket].push(lot);
  }

  assert.deepEqual(counts, {
    'Partially Harvested': 1,
    'Harvest Ongoing': 2,
    'Harvest Due': 1,
    'Upcoming': 1,
    'Planned Later': 1,
    'Fully Harvested': 2,
    'No Date Set': 2,
  });

  const bucketCountSum = Object.values(counts).reduce((sum, n) => sum + n, 0);
  assert.equal(bucketCountSum, fixture.length);

  const bucketAreaSum = Number(
    KPI_STATUS_BUCKETS.reduce((sum, key) => sum + sumParcelAreaHa(areaByBucket[key], { round: false }), 0).toFixed(2)
  );
  assert.equal(bucketAreaSum, sumParcelAreaHa(fixture));
});

test('evaluateLotMetrics uses Asia/Manila calendar day consistent with getHarvestTracker', () => {
  // 2026-12-07T16:30:00Z is 2026-12-08 00:30 Asia/Manila (still Dec 7 in UTC/US timezones)
  const manilaAfterMidnight = new Date('2026-12-07T16:30:00Z');
  const dueDec8 = evaluateLotMetrics({
    id: 'TZ-1',
    areaHa: 5,
    plannedHarvestDate: '2026-12-08',
    harvestEntries: [],
  }, manilaAfterMidnight);
  assert.equal(dueDec8.daysUntilHarvest, 0);
  assert.equal(dueDec8.harvestTracker.state, 'ongoing');
  assert.equal(getKpiStatusBucket(dueDec8), 'Harvest Ongoing');

  const dueDec10 = evaluateLotMetrics({
    id: 'TZ-2',
    areaHa: 5,
    plannedHarvestDate: '2026-12-10',
    harvestEntries: [],
  }, manilaAfterMidnight);
  assert.equal(dueDec10.daysUntilHarvest, 2);
  assert.equal(getKpiStatusBucket(dueDec10), 'Harvest Due');
});

test('map status legend counts match KPI strip counts including unplotted lots and distinct Ongoing/Partial/No-date colors', () => {
  const poly = [[10.81, 123.01], [10.82, 123.01], [10.82, 123.02]];
  const fixture = [
    makeLot({ id: 'M1', areaHa: 12, plannedHarvestDate: '2026-12-01', harvestEntries: [{ id: 'c1', date: '2026-12-02', areaHa: 4 }], coordinates: poly }), // Partial cut (plotted)
    makeLot({ id: 'M2', areaHa: 9, plannedHarvestDate: '2026-12-01', coordinates: null }), // Ongoing 0% cut (NO polygon!)
    makeLot({ id: 'M3', areaHa: 6, plannedHarvestDate: '2026-12-10', coordinates: poly }), // Harvest due
    makeLot({ id: 'M4', areaHa: 8, plannedHarvestDate: '2026-12-22', coordinates: poly }), // Upcoming
    makeLot({ id: 'M5', areaHa: 15, plannedHarvestDate: '2027-02-01', coordinates: poly }), // Planned later
    makeLot({ id: 'M6', areaHa: 10, plannedHarvestDate: '2026-10-10', harvestEntries: [{ id: 'c2', date: '2026-10-15', areaHa: 10 }], coordinates: poly }), // Fully harvested
    makeLot({ id: 'M7', areaHa: 5, plannedHarvestDate: null, coordinates: poly }), // No date set
  ];

  // Legend exposes all 7 buckets in the same order as KPI_STATUS_BUCKETS
  assert.deepEqual(STATUS_LEGEND_ITEMS.map((item) => item.key), KPI_STATUS_BUCKETS);

  const stripCounts = Object.fromEntries(KPI_STATUS_BUCKETS.map((k) => [k, 0]));
  for (const lot of fixture) stripCounts[getKpiStatusBucket(lot)] += 1;

  const legend = summarizeMapLegend(fixture);
  assert.deepEqual(legend.counts, stripCounts);
  assert.equal(Object.values(legend.counts).reduce((sum, n) => sum + n, 0), fixture.length);
  assert.equal(legend.totalLots, fixture.length);
  assert.equal(legend.unplottedCount, 1);

  // Distinct polygon colors for Partial cut (orange), Ongoing (rose), and No date set (neutral slate)
  const partialColor = getStatusColors(fixture[0]).map.fill;
  const ongoingColor = getStatusColors(fixture[1]).map.fill;
  const noDateColor = getStatusColors(fixture[6]).map.fill;
  assert.notEqual(partialColor, ongoingColor);
  assert.notEqual(ongoingColor, noDateColor);
  assert.notEqual(partialColor, noDateColor);
});
