import assert from 'node:assert/strict';
import { getHarvestTracker, normalizeHarvestEntries } from '../src/utils/caneCalculations.js';
import { InvalidLotInput, parseDispatch, parseNewLot } from '../server/lotValidation.js';

let passed = 0;
let failed = 0;

function check(name, run) {
  try {
    run();
    passed += 1;
    console.log(`PASS ${name}`);
  } catch (error) {
    failed += 1;
    console.error(`FAIL ${name}\n${error.message}`);
  }
}

const entry = { id: 'cut-1', date: '2026-11-02', areaHa: 0.5, tonsNetCane: 12.5, lkgTc: 2.75 };
const expectedLegacy = '{"id":"cut-1","date":"2026-11-02","areaHa":0.5,"tonsNetCane":12.5,"lkgTc":2.75,"notes":"","coordinates":null';
const recordedAt = '2026-11-02T02:00:00Z';
const rawReported = { totalTons: 12.3456, totalHa: null, overallLkgTc: 0 };
const inspectorEntry = { ...entry, areaHa: null, source: 'inspector_total', rawReported };
const reportWithExtras = { extra: true, ...rawReported };
const invalidReports = [{ totalTons: NaN, totalHa: '1', overallLkgTc: Infinity }, { totalTons: '12.5' }];
const nonplainReports = [[12.5], Object.create({ totalTons: 12.5 }), new Date(recordedAt)];
const lot = { id: 'lot-1', planter: 'Planter', hacienda: 'Farm', sector: 'Sector', areaHa: 1 };

function normalize(input) {
  const entries = normalizeHarvestEntries([input]);
  assert.equal(entries.length, 1);
  return entries[0];
}

function validate(input) {
  const dispatch = { scheduledDate: null, harvestEntries: [input] };
  assert.deepEqual(parseNewLot({ ...lot, harvestEntries: [input] }).harvestEntries, [input]);
  assert.deepEqual(parseDispatch({ dispatch }).dispatch.harvestEntries, [input]);
}

function reject(input) {
  assert.throws(() => parseNewLot({ ...lot, harvestEntries: [input] }), InvalidLotInput);
  assert.throws(() => parseDispatch({ dispatch: { scheduledDate: null, harvestEntries: [input] } }), InvalidLotInput);
}

check('normalize legacy entry byte for byte', () => {
  assert.equal(JSON.stringify(normalize(entry)), `${expectedLegacy}}`);
});

for (const source of ['weighbridge', 'gps']) {
  check(`normalize ${source} entry byte for byte`, () => {
    const actual = normalize({ ...entry, recordedAt, source });
    assert.equal(JSON.stringify(actual), `${expectedLegacy},"recordedAt":"${recordedAt}","source":"${source}"}`);
  });
}

check('normalize inspector report with null hectares', () => {
  const [actual] = normalizeHarvestEntries(JSON.stringify([inspectorEntry]));
  assert.deepEqual(actual, { ...inspectorEntry, notes: '', coordinates: null });
  const tracker = getHarvestTracker({ harvestEntries: [actual] }, new Date(recordedAt));
  assert.equal(tracker.source, 'inspector_total');
});

check('normalize report with extra keys', () => {
  assert.deepEqual(normalize({ ...inspectorEntry, rawReported: reportWithExtras }).rawReported, rawReported);
});

check('normalize mixed valid and invalid report fields', () => {
  const actual = normalize({ ...inspectorEntry, rawReported: { totalTons: NaN, totalHa: '1', overallLkgTc: null } });
  assert.deepEqual(actual.rawReported, { overallLkgTc: null });
});

check('normalize drops reports with no valid fields', () => {
  for (const report of [...invalidReports, ...nonplainReports, {}, null]) {
    assert.equal(Object.hasOwn(normalize({ ...inspectorEntry, rawReported: report }), 'rawReported'), false);
  }
});

check('normalize still drops entries with zero hectares', () => {
  assert.deepEqual(normalizeHarvestEntries([{ ...inspectorEntry, areaHa: 0 }]), []);
});

check('normalize still strips unknown source', () => {
  assert.equal(JSON.stringify(normalize({ ...entry, source: 'unknown' })), `${expectedLegacy}}`);
});

for (const [name, input] of [
  ['legacy', entry],
  ['weighbridge', { ...entry, source: 'weighbridge', recordedAt }],
  ['gps', { ...entry, source: 'gps', recordedAt }],
  ['inspector report with null hectares', inspectorEntry],
  ['report limits and nullable fields', { ...inspectorEntry, rawReported: { totalTons: 1e8, totalHa: 0, overallLkgTc: null } }],
]) {
  check(`server accepts ${name}`, () => validate(input));
}

check('server rejects raw report with extras and accepts normalized report', () => {
  const input = { ...inspectorEntry, rawReported: reportWithExtras };
  reject(input);
  validate(normalize(input));
});

check('server rejects NaN, strings, and nonplain reports', () => {
  for (const report of [...invalidReports, ...nonplainReports, null]) {
    reject({ ...inspectorEntry, rawReported: report });
  }
});

check('server rejects values outside report bounds', () => {
  for (const key of Object.keys(rawReported)) {
    for (const value of [-1, 1e8 + 1]) reject({ ...inspectorEntry, rawReported: { [key]: value } });
  }
});

check('server still rejects zero hectares, unknown sources and unknown entry keys', () => {
  reject({ ...inspectorEntry, areaHa: 0 });
  reject({ ...entry, source: 'unknown' });
  reject({ ...entry, extra: true });
});

check('server keeps inspector_total scoped to entries', () => {
  const dispatch = { scheduledDate: null, harvestActivity: [{ source: 'inspector_total', recordedAt }] };
  assert.throws(() => parseDispatch({ dispatch }), InvalidLotInput);
});

console.log(`${passed} PASS, ${failed} FAIL`);
if (failed) process.exitCode = 1;
