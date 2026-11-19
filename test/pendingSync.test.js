import assert from 'node:assert/strict';
import test from 'node:test';
import { getPendingChanges, sameStoredValue } from '../src/utils/pendingSync.js';

test('database JSON key order is ignored while array order and removed values remain significant', () => {
  assert.equal(sameStoredValue({ notes: 'Saved', logs: [{ area: 1, tons: 60 }] },
    { logs: [{ tons: 60, area: 1 }], notes: 'Saved' }), true);
  assert.equal(sameStoredValue([1, 2], [2, 1]), false);
  assert.equal(sameStoredValue({ notes: null }, {}), false);
  assert.deepEqual(getPendingChanges({ planter: 'Saved', dispatch: { notes: 'Old', logs: [1], activity: true } },
    { planter: undefined, dispatch: { notes: 'New', logs: [1] } }), [
    { path: 'dispatch.notes', before: 'Old', after: 'New' },
    { path: 'dispatch.activity', before: true, after: undefined },
  ]);
});
