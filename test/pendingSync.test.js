import assert from 'node:assert/strict';
import test from 'node:test';
import { getPendingChanges, sameStoredValue, classifyPendingError, pendingLotMessages } from '../src/utils/pendingSync.js';

test('per-lot messages separate transient failures from missing records and access failures', () => {
  for (const message of ['Failed to fetch', 'Request timed out', 'HTTP 503']) assert.equal(classifyPendingError(message), 'retry');
  for (const message of ['HTTP 401', 'HTTP 403', 'RLS denied', '404 not found', '0 rows updated']) assert.equal(classifyPendingError(message), 'review');
  const messages = pendingLotMessages([
    { lotId: 'LOT-FG105', lastError: 'This lot could not be found.' },
    { lotId: 'LOT-FG103', lastError: 'Failed to fetch' },
    { lotId: 'LOT-FG105', lastError: 'Failed to fetch' },
  ]);
  assert.equal(messages.length, 2);
  assert.equal(messages[0].reason, 'This lot could not be found.');
  assert.equal(messages[0].status, 'review');
  assert.equal(messages[1].status, 'retry');
});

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
