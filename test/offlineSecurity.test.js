import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { getLotStorageScope, setLotStorageSession, LEGACY_PENDING_KEY } from '../src/services/lotStorage.js';

const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === '../supabaseClient.js') {
      const mock = 'export const supabase = globalThis.auditClient; export const createSessionClient = globalThis.auditSessionClient;';
      return { url: 'data:text/javascript,' + encodeURIComponent(mock), shortCircuit: true };
    }
    if (specifier === '../data/initialLots') {
      return { url: 'data:text/javascript,export%20const%20INITIAL_LOTS%20%3D%20%5B%5D', shortCircuit: true };
    }
    if (specifier === '../utils/caneCalculations') return next(specifier + '.js', context);
    return next(specifier, context);
  },
});
function makeClient(token) { return {
  from: () => {
    const filters = {};
    let payload;
    const query = {
      update: (value) => { payload = value; return query; },
      insert: (value) => { payload = value; return query; },
      single: async () => {
        await token();
        if (cloudRow) return { data: null, error: { code: '23505' } };
        cloudRow = { ...payload, row_version: 'v1' };
        return { data: cloudRow, error: null };
      },
      delete: () => query,
      eq: (column, value) => { filters[column] = value; return query; },
      select: () => query,
      maybeSingle: async () => {
        await token();
        return { data: cloudRow, error: null };
      },
      then: (resolve, reject) => (async () => {
        await token();
        requests.push(filters);
        if (onWrite) onWrite();
        if (writeResponse) return writeResponse(filters, payload);
        return { data: filters.row_version === 'v1' ? [{ row_version: 'v2' }] : [], error: null };
      })().then(resolve, reject),
    };
    return query;
  },
}; }
globalThis.auditClient = {
  ...makeClient(async () => {}),
  auth: { getSession: async () => { if (authFailure) throw new Error('Failed to fetch'); return { data: { session } }; } },
};
globalThis.auditSessionClient = makeClient;
let session;
let requests;
let onWrite;
let cloudRow;
let writeResponse;
let authFailure;
const { enqueuePendingOperation, getPendingOperations, mergeLotsWithPendingOps, replayPendingOperations,
  getPendingOperationReview, approvePendingOperation, clearPendingOperations } =
  await import('../src/services/lotService.js');
hooks.deregister();

function login(id, role = 'admin') {
  const user = { id, app_metadata: { role } };
  session = { user, access_token: 'local-fixture' };
  setLotStorageSession('test-project', user);
}

function reset() {
  setLotStorageSession('test-project', null);
  const data = new Map();
  globalThis.localStorage = {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: (key) => data.delete(key),
  };
  requests = [];
  onWrite = null;
  cloudRow = { id: 'lot-a', row_version: 'v2', dispatch: { notes: 'Database edit' } };
  writeResponse = null;
  authFailure = false;
}

const queueDispatch = (lotId, expectedVersion) => enqueuePendingOperation({
  type: 'UPDATE_DISPATCH', lotId, expectedVersion, payload: { dispatch: { notes: 'Draft' } },
});

test('offline drafts are visible and replayable only by their original editor', async () => {
  reset();
  localStorage.setItem(LEGACY_PENDING_KEY, '[{"type":"DELETE_LOT"}]');
  login('editor-a');
  assert.equal(localStorage.getItem(LEGACY_PENDING_KEY), null);
  assert.equal(getPendingOperations().length, 0);
  queueDispatch('lot-a', 'v1');
  for (const [id, role] of [['viewer-b', 'readonly'], ['editor-c', 'admin']]) {
    login(id, role);
    assert.equal(getPendingOperations().length, 0);
    assert.equal(mergeLotsWithPendingOps([{ id: 'lot-a' }])[0].dispatch, undefined);
    assert.equal((await replayPendingOperations()).replayed, 0);
  }
  login('editor-a');
  assert.equal(getPendingOperations().length, 1);
  assert.equal((await replayPendingOperations()).replayed, 1);
  assert.deepEqual(requests, [{ id: 'lot-a', row_version: 'v1' }]);
});

test('role changes stop the remaining writes and stale versions remain queued', async () => {
  reset();
  login('editor-a');
  const editor = getLotStorageScope();
  queueDispatch('lot-a', 'v1');
  queueDispatch('lot-b', 'stale');
  onWrite = () => login('editor-a', 'readonly');
  assert.equal((await replayPendingOperations()).replayed, 1);
  assert.equal(requests.length, 1);
  assert.equal(getPendingOperations().length, 0);
  assert.equal(getPendingOperations(editor).length, 1);
  onWrite = null;
  login('editor-a');
  const result = await replayPendingOperations();
  assert.equal(result.replayed, 0);
  assert.match(result.errors[0].error, /changed since/);
  assert.equal(getPendingOperations().length, 1);
});

test('a lost response is acknowledged when the database already has the exact saved edit', async () => {
  reset();
  login('editor-a');
  cloudRow.dispatch = { notes: 'Draft' };
  queueDispatch('lot-a', 'stale');
  const result = await replayPendingOperations();
  assert.equal(result.replayed, 1);
  assert.equal(getPendingOperations().length, 0);
  assert.deepEqual(requests, [{ id: 'lot-a', row_version: 'stale' }]);
});

test('lost detail, boundary and delete responses are acknowledged without repeating their changes', async () => {
  for (const operation of [
    { type: 'UPDATE_DETAILS', payload: { planter: 'Planter A', areaHa: 2, millingDestination: 'HPCO' } },
    { type: 'UPDATE_BOUNDARY', payload: { coordinates: [[10, 123], [10.1, 123], [10, 123.1]], areaHa: 2 } },
    { type: 'DELETE_LOT' },
  ]) {
    reset();
    login('editor-a');
    writeResponse = (filters, patch) => {
      if (filters.row_version !== 'v1') return { data: [], error: null };
      cloudRow = operation.type === 'DELETE_LOT' ? null : { ...cloudRow, ...patch, row_version: 'v2' };
      return { data: [{ row_version: 'v2' }], error: null };
    };
    enqueuePendingOperation({ ...operation, lotId: 'lot-a', expectedVersion: 'v1' });
    assert.equal((await replayPendingOperations()).replayed, 1);
    enqueuePendingOperation({ ...operation, lotId: 'lot-a', expectedVersion: 'stale' });
    assert.equal((await replayPendingOperations()).replayed, 1);
    assert.equal(getPendingOperations().length, 0);
  }
});

test('overlapping retries share one replay and a network exception preserves the draft', async () => {
  reset();
  login('editor-a');
  queueDispatch('lot-a', 'v1');
  const first = replayPendingOperations();
  assert.equal(replayPendingOperations(), first);
  assert.equal((await first).replayed, 1);
  assert.equal(requests.length, 1);
  queueDispatch('lot-b', 'v1');
  authFailure = true;
  assert.equal((await replayPendingOperations()).remaining, 1);
  assert.equal(getPendingOperations()[0].lastError, 'Failed to fetch');
  authFailure = false;
  assert.equal((await replayPendingOperations()).replayed, 1);
});

test('a conflict blocks later writes on the same lot until its saved edit is reviewed', async () => {
  reset();
  login('editor-a');
  queueDispatch('lot-a', 'stale');
  enqueuePendingOperation({ type: 'DELETE_LOT', lotId: 'lot-a', expectedVersion: 'v1' });
  const result = await replayPendingOperations();
  assert.equal(result.remaining, 2);
  assert.equal(requests.length, 1);
  assert.match(result.errors[0].error, /changed since/);
  assert.match(result.errors[1].error, /Waiting for/);
});

test('review compares the saved values and retries against exactly the reviewed version', async () => {
  reset();
  login('editor-a');
  queueDispatch('lot-a', 'stale');
  const review = await getPendingOperationReview(getPendingOperations()[0].opId);
  assert.deepEqual(review.changes, [{ path: 'dispatch.notes', before: 'Database edit', after: 'Draft' }]);
  assert.equal(requests.length, 0);
  const next = approvePendingOperation(review);
  assert.equal(next[0].expectedVersion, 'v2');
  writeResponse = (filters, payload) => {
    assert.equal(filters.row_version, 'v2');
    assert.deepEqual(payload, { dispatch: { notes: 'Draft' } });
    return { data: [{ ...cloudRow, ...payload, row_version: 'v3' }], error: null };
  };
  assert.equal((await replayPendingOperations()).replayed, 1);
  assert.equal(getPendingOperations().length, 0);
});

test('review rejects changed drafts and preserves conflicts changed again after review', async () => {
  reset();
  login('editor-a');
  queueDispatch('lot-a', 'stale');
  const review = await getPendingOperationReview(getPendingOperations()[0].opId);
  queueDispatch('lot-a', 'stale');
  assert.throws(() => approvePendingOperation(review), /saved edit changed/);
  const refreshed = await getPendingOperationReview(getPendingOperations()[0].opId);
  approvePendingOperation(refreshed);
  cloudRow = { ...cloudRow, row_version: 'v3', dispatch: { notes: 'Newer database edit' } };
  const result = await replayPendingOperations();
  assert.equal(result.replayed, 0);
  assert.equal(result.remaining, 1);
  assert.match(result.errors[0].error, /changed since/);
  login('editor-a', 'readonly');
  assert.throws(() => approvePendingOperation(refreshed), /Account changed/);
});

test('version advances propagate through three different operations on the same lot', async () => {
  reset();
  login('editor-a');
  queueDispatch('lot-a', 'v1');
  enqueuePendingOperation({ type: 'UPDATE_DETAILS', lotId: 'lot-a', expectedVersion: 'v1', payload: {} });
  enqueuePendingOperation({ type: 'DELETE_LOT', lotId: 'lot-a', expectedVersion: 'v1' });
  let version = 1;
  writeResponse = (filters) => {
    assert.equal(filters.row_version, 'v' + version);
    return { data: [{ row_version: 'v' + ++version }], error: null };
  };
  assert.equal((await replayPendingOperations()).replayed, 3);
  assert.equal(getPendingOperations().length, 0);
});

test('permanent errors stop automatic replay and discard removes only explicitly selected operations', async () => {
  reset();
  login('editor-a');
  queueDispatch('lot-a', 'stale');
  await replayPendingOperations();
  const blocked = getPendingOperations()[0];
  assert.equal(blocked.needsReview, true);
  await replayPendingOperations();
  assert.equal(requests.length, 1);
  queueDispatch('lot-b', 'v1');
  assert.equal(clearPendingOperations().length, 2);
  const remaining = clearPendingOperations(getLotStorageScope(), [blocked.opId]);
  assert.equal(remaining.length, 1);
  assert.equal(remaining[0].lotId, 'lot-b');
});

test('a complete local registration can be explicitly reviewed for restoration under its original ID', async () => {
  reset();
  login('editor-a');
  cloudRow = null;
  enqueuePendingOperation({ type: 'UPDATE_DETAILS', lotId: 'LOT-FG105', expectedVersion: 'stale',
    payload: { planter: 'Local planter', hacienda: 'Saved hacienda', areaHa: 2 } });
  const review = await getPendingOperationReview(getPendingOperations()[0].opId);
  assert.equal(review.restoreLot.id, 'LOT-FG105');
  const next = approvePendingOperation(review);
  assert.equal(next[0].type, 'RESTORE_LOT');
  assert.equal(next[0].lotId, 'LOT-FG105');
  assert.equal(next[0].needsReview, false);
  assert.equal((await replayPendingOperations()).replayed, 1);
  assert.equal(cloudRow.id, 'LOT-FG105');
  assert.equal(cloudRow.planter, 'Local planter');
  assert.equal(getPendingOperations().length, 0);
});
