import assert from 'node:assert/strict';
import { deriveEntryFromRunningTotal, summarizeLoggedHarvest } from '../src/utils/caneCalculations.js';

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

function derive(reported, harvestEntries = [], remainingHa) {
  return deriveEntryFromRunningTotal({ reported, logged: summarizeLoggedHarvest(harvestEntries), remainingHa });
}

function expectErrors(result, codes) {
  assert.deepEqual(result.errors.map(({ code }) => code), codes);
  assert.ok(result.errors.every(({ message }) => typeof message === 'string' && message.trim()));
}

const firstEntry = { tonsNetCane: 20, areaHa: 0.5, lkgTc: 2 };

check('first entry with nothing logged', () => {
  assert.deepEqual(summarizeLoggedHarvest([]), {
    loggedTons: 0, loggedHa: 0, loggedLkgTc: null, lkgTcIsClean: true,
  });
  assert.deepEqual(derive({ totalTons: '20', totalHa: '0.75', overallLkgTc: '2.5' }), {
    newTons: 20, newHa: 0.75, newLkgTc: 2.5, canDeriveLkgTc: true, errors: [],
  });
});

check('normal total after one entry', () => {
  assert.deepEqual(derive({ totalTons: 40, totalHa: 1.25, overallLkgTc: 2.5 }, [firstEntry]), {
    newTons: 20, newHa: 0.75, newLkgTc: 3, canDeriveLkgTc: true, errors: [],
  });
});

check('normal total after three partial entries', () => {
  const entries = JSON.stringify([
    { tonsNetCane: '4', areaHa: '1.25', lkgTc: '1.5' },
    { tonsNetCane: 6, areaHa: null, lkgTc: 2 },
    { tonsNetCane: 10, areaHa: 2.5, lkgTc: 2.5 },
  ]);
  assert.deepEqual(summarizeLoggedHarvest(entries), {
    loggedTons: 20, loggedHa: 3.75, loggedLkgTc: 2.15, lkgTcIsClean: true,
  });
  assert.deepEqual(derive({ totalTons: 30, totalHa: 4.5, overallLkgTc: 2.6 }, entries), {
    newTons: 10, newHa: 0.75, newLkgTc: 3.5, canDeriveLkgTc: true, errors: [],
  });
});

check('total lower than logged', () => {
  const result = derive({ totalTons: 19, totalHa: 0.25, overallLkgTc: 2 }, [firstEntry]);
  assert.equal(result.newTons, -1);
  assert.equal(result.newHa, -0.25);
  assert.equal(result.canDeriveLkgTc, false);
  expectErrors(result, ['TONS_NOT_ABOVE_LOGGED', 'HA_BELOW_LOGGED']);
});

check('total equal to logged', () => {
  const result = derive({ totalTons: 20 }, [firstEntry]);
  assert.equal(result.newTons, 0);
  assert.equal(result.newLkgTc, null);
  expectErrors(result, ['TONS_NOT_ABOVE_LOGGED']);
});

check('blank hectares', () => {
  const result = derive({ totalTons: 25, totalHa: ' ' }, [firstEntry]);
  assert.equal(result.newHa, null);
  expectErrors(result, []);
});

check('hectares equal to logged', () => {
  const result = derive({ totalTons: 25, totalHa: 0.5 }, [firstEntry]);
  assert.equal(result.newHa, null);
  expectErrors(result, []);
});

check('remaining hectares exceeded', () => {
  const result = derive({ totalTons: 25, totalHa: 1.25 }, [firstEntry], 0.7);
  assert.equal(result.newHa, 0.75);
  expectErrors(result, ['HA_EXCEEDS_REMAINING']);
});

check('missing LKG/TC on a logged entry', () => {
  const entries = [firstEntry, { tonsNetCane: 3, lkgTc: null }];
  const summary = summarizeLoggedHarvest(entries);
  assert.equal(summary.loggedLkgTc, 2);
  assert.equal(summary.lkgTcIsClean, false);
  const result = derive({ totalTons: 30, overallLkgTc: 2 }, entries);
  assert.equal(result.canDeriveLkgTc, false);
  assert.equal(result.newLkgTc, null);
  expectErrors(result, []);
});

check('new tons near zero', () => {
  const roundedToZero = derive({ totalTons: 20.0004, overallLkgTc: 2 }, [firstEntry]);
  assert.equal(roundedToZero.newTons, 0);
  assert.equal(roundedToZero.canDeriveLkgTc, false);
  assert.equal(roundedToZero.newLkgTc, null);
  expectErrors(roundedToZero, ['TONS_NOT_ABOVE_LOGGED']);

  const atThreshold = derive({ totalTons: 20.001, overallLkgTc: 2 }, [firstEntry]);
  assert.equal(atThreshold.newTons, 0.001);
  assert.equal(atThreshold.canDeriveLkgTc, false);
  assert.equal(atThreshold.newLkgTc, null);
  expectErrors(atThreshold, []);
});

check('decimals and floating-point noise', () => {
  const entries = [{ tonsNetCane: 0.1, areaHa: 0.1 }, { tonsNetCane: 0.2, areaHa: 0.2 }];
  const result = derive({ totalTons: 0.4236, totalHa: 0.604 }, entries, 0.3 - Number.EPSILON);
  assert.equal(result.newTons, 0.124);
  assert.equal(result.newHa, 0.3);
  expectErrors(result, []);

  const equalArea = derive({ totalTons: 0.4, totalHa: 0.3 }, entries);
  assert.equal(equalArea.newHa, null);
  expectErrors(equalArea, []);
});

check('missing or nonnumeric total tons', () => {
  for (const totalTons of [undefined, '', ' ', 'invalid', NaN]) {
    const result = derive({ totalTons, totalHa: 0.75, overallLkgTc: 2 }, [firstEntry]);
    assert.equal(result.newTons, null);
    assert.equal(result.newHa, 0.25);
    assert.equal(result.canDeriveLkgTc, false);
    expectErrors(result, ['MISSING_TOTAL_TONS']);
  }
});

check('negative derived LKG/TC', () => {
  const result = derive({ totalTons: 25, overallLkgTc: 1 }, [firstEntry]);
  assert.equal(result.newLkgTc, -3);
  expectErrors(result, ['NEGATIVE_LKGTC']);
});

check('zero logged tons contribute no LKG/TC weight', () => {
  const entries = [{ tonsNetCane: 0, areaHa: 0.5 }, { tonsNetCane: 0, lkgTc: 9 }];
  assert.deepEqual(summarizeLoggedHarvest(entries), {
    loggedTons: 0, loggedHa: 0.5, loggedLkgTc: null, lkgTcIsClean: true,
  });
  assert.equal(derive({ totalTons: 5, overallLkgTc: 2 }, entries).newLkgTc, 2);
});

console.log(`${passed} PASS, ${failed} FAIL`);
if (failed) process.exitCode = 1;
