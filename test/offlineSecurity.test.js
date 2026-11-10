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
globalThis.auditClient = { auth: { getSession: async () => ({ data: { session } }) } };
globalThis.auditSessionClient = (token) => ({
  from: () => {
    const filters = {};
    const query = {
      update: () => query,
      eq: (column, value) => { filters[column] = value; return query; },
      select: async () => {
        await token();
        requests.push(filters);
        if (onWrite) onWrite();
        return { data: filters.row_version === 'v1' ? [{ row_version: 'v2' }] : [], error: null };
      },
    };
    return query;
  },
});
let session;
let requests;
let onWrite;
const { enqueuePendingOperation, getPendingOperations, mergeLotsWithPendingOps, replayPendingOperations } =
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
