import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_LKG_TC,
  calculateHarvestEntryProduction,
  detectSwappedCaneValues,
  evaluateLotMetrics,
  summarizeTableLotProduction,
  validateLkgTcInput,
} from '../src/utils/caneCalculations.js';
import {
  InvalidLotInput,
  parseDispatch,
  parseNewLot,
} from '../server/lotValidation.js';

test('validateLkgTcInput caps at 10 and warns between 3 and 10', () => {
  assert.equal(MAX_LKG_TC, 10);

  assert.deepEqual(validateLkgTcInput(''), { ok: true, error: null, warning: null });
  assert.deepEqual(validateLkgTcInput(1.65), { ok: true, error: null, warning: null });
  assert.deepEqual(validateLkgTcInput(3), { ok: true, error: null, warning: null });

  const highWarn = validateLkgTcInput(4.5);
  assert.equal(highWarn.ok, true);
  assert.equal(highWarn.error, null);
  assert.match(highWarn.warning, /high LKG\/TC/i);

  const atMax = validateLkgTcInput(10);
  assert.equal(atMax.ok, true);
  assert.ok(atMax.warning);

  const overCap = validateLkgTcInput(10.01);
  assert.equal(overCap.ok, false);
  assert.match(overCap.error, /cannot exceed 10/i);

  const negative = validateLkgTcInput(-1);
  assert.equal(negative.ok, false);
  assert.ok(negative.error);
});

test('detectSwappedCaneValues and calculateHarvestEntryProduction flag swap patterns accurately', () => {
  // Explicit prompt test case 1: tons=1.32 / lkgTc=13.89
  assert.equal(detectSwappedCaneValues(1.32, 13.89), true);
  const prodCase1 = calculateHarvestEntryProduction(1.32, 1, ['13.89']);
  assert.equal(prodCase1.invalidRateIndex, 0);
  assert.match(prodCase1.rateError, /cannot exceed 10/i);
  assert.equal(prodCase1.looksSwapped, true);

  // Explicit prompt test case 2: tons=90 / lkgTc=153
  assert.equal(detectSwappedCaneValues(90, 153), true);
  const prodCase2 = calculateHarvestEntryProduction(90, 2, ['153']);
  assert.equal(prodCase2.invalidRateIndex, 0);
  assert.match(prodCase2.rateError, /cannot exceed 10/i);
  assert.equal(prodCase2.looksSwapped, true);

  // Swapped pattern within valid cap (<= 10) still warns so user can confirm
  assert.equal(detectSwappedCaneValues(2.5, 4.2), true);
  const prodSwappedValid = calculateHarvestEntryProduction(2.5, 1, ['4.2']);
  assert.equal(prodSwappedValid.invalidRateIndex, -1);
  assert.equal(prodSwappedValid.averageRate, 4.2);
  assert.equal(prodSwappedValid.looksSwapped, true);
  assert.ok(prodSwappedValid.highRateWarning);

  // Normal values do NOT trigger swap warning
  assert.equal(detectSwappedCaneValues(47.21, 1.43), false);
  const prodNormal = calculateHarvestEntryProduction(47.21, 6.2, ['1.43']);
  assert.equal(prodNormal.invalidRateIndex, -1);
  assert.equal(prodNormal.looksSwapped, false);
  assert.equal(prodNormal.highRateWarning, null);

  // High LKG/TC (between 3 and 10) with normal tons warns high-rate only, NOT swapped
  assert.equal(detectSwappedCaneValues(40, 4.5), false);
  const prodHighNotSwapped = calculateHarvestEntryProduction(40, 2, ['4.5']);
  assert.equal(prodHighNotSwapped.invalidRateIndex, -1);
  assert.equal(prodHighNotSwapped.looksSwapped, false);
  assert.ok(prodHighNotSwapped.highRateWarning);
});

test('summarizeTableLotProduction weights by raw entry-level pairs without pre-rounding and falls back only when no entries', () => {
  // Lot A has two entries: 100 MT with LKG/TC 1.50, and 400 MT with NO LKG/TC.
  // Lot-level weighting would wrongly weight 1.50 by 500 MT; entry-level weights 1.50 by 100 MT only.
  const lotA = evaluateLotMetrics({
    id: 'LOT-A',
    areaHa: 10,
    harvestEntries: [
      { id: 'a1', date: '2026-12-01', areaHa: 2, tonsNetCane: 100, lkgTc: 1.5 },
      { id: 'a2', date: '2026-12-02', areaHa: 5, tonsNetCane: 400, lkgTc: null },
    ],
  }, new Date('2026-12-07T12:00:00+08:00'));

  // Lot B has no harvestEntries — should fall back to lot-level raw tonsNetCane & lkgTc.
  const lotB = evaluateLotMetrics({
    id: 'LOT-B',
    areaHa: 5,
    tonsNetCane: 100,
    lkgTc: 2.0,
    harvestEntries: [],
  }, new Date('2026-12-07T12:00:00+08:00'));

  const summary = summarizeTableLotProduction([lotA, lotB]);
  assert.equal(summary.totalTons, 600);
  assert.equal(summary.lotsWithTons, 2);
  assert.equal(summary.tonsWithLkg, 200);
  assert.ok(Math.abs(summary.lkgTc - 1.75) < 1e-9, `Expected 1.75, got ${summary.lkgTc}`);

  // Verify no per-lot pre-rounding on tons or LKG/TC
  const precisionSummary = summarizeTableLotProduction([
    {
      id: 'LOT-P1',
      harvestEntries: [{ id: 'p1', date: '2026-12-01', areaHa: 1, tonsNetCane: 10.004, lkgTc: 1.5004 }],
    },
    {
      id: 'LOT-P2',
      harvestEntries: [{ id: 'p2', date: '2026-12-02', areaHa: 1, tonsNetCane: 10.004, lkgTc: 1.5004 }],
    },
  ]);
  assert.ok(Math.abs(precisionSummary.totalTons - 20.008) < 1e-9);
  assert.ok(Math.abs(precisionSummary.lkgTc - 1.5004) < 1e-9);
});

test('server lotValidation rejects new lkgTc > 10, accepts 3-10, and preserves unchanged legacy entries', () => {
  const baseNewLot = {
    id: 'LOT-NEW-1',
    planter: 'Juan Dela Cruz',
    hacienda: 'Hda. San Jose',
    sector: 'Silay City',
    areaHa: 5.5,
  };

  // Valid normal and high-but-allowed (<= 10) values pass
  assert.equal(parseNewLot({ ...baseNewLot, lkgTc: 1.75 }).lkgTc, 1.75);
  assert.equal(parseNewLot({ ...baseNewLot, lkgTc: 9.5 }).lkgTc, 9.5);
  assert.equal(parseNewLot({ ...baseNewLot, lkgTc: 10 }).lkgTc, 10);

  // Out-of-range (> 10) rejected with clear message
  assert.throws(
    () => parseNewLot({ ...baseNewLot, lkgTc: 13.89 }),
    (err) => err instanceof InvalidLotInput && /0 and 10/.test(err.message)
  );
  assert.throws(
    () => parseNewLot({
      ...baseNewLot,
      harvestEntries: [{ id: 'e1', date: '2026-12-05', areaHa: 1, tonsNetCane: 90, lkgTc: 153 }],
    }),
    (err) => err instanceof InvalidLotInput && /0 and 10/.test(err.message)
  );

  // parseDispatch rejects a new out-of-range entry
  assert.throws(
    () => parseDispatch({
      dispatch: {
        scheduledDate: '2026-12-05',
        harvestEntries: [{ id: 'new-1', date: '2026-12-05', areaHa: 1, tonsNetCane: 1.32, lkgTc: 13.89 }],
      },
    }),
    (err) => err instanceof InvalidLotInput && /0 and 10/.test(err.message)
  );

  // parseDispatch preserves an unchanged existing legacy entry with lkgTc > 10 when adding a valid new entry
  const existingEntries = [{ id: 'legacy-1', date: '2026-11-20', areaHa: 2, tonsNetCane: 50, lkgTc: 15.5 }];
  const saved = parseDispatch({
    dispatch: {
      scheduledDate: '2026-11-20',
      harvestEntries: [
        ...existingEntries,
        { id: 'new-2', date: '2026-12-06', areaHa: 1, tonsNetCane: 40, lkgTc: 1.65 },
      ],
    },
  }, existingEntries);
  assert.equal(saved.dispatch.harvestEntries.length, 2);

  // Modifying a legacy entry to a different out-of-range value is still rejected
  assert.throws(
    () => parseDispatch({
      dispatch: {
        scheduledDate: '2026-11-20',
        harvestEntries: [{ id: 'legacy-1', date: '2026-11-20', areaHa: 2, tonsNetCane: 50, lkgTc: 20 }],
      },
    }, existingEntries),
    (err) => err instanceof InvalidLotInput && /0 and 10/.test(err.message)
  );
});
