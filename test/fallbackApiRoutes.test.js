import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import test from 'node:test';

test('authenticated JSON fallback validates writes, returns 404 and redacts failures', async (t) => {
  const dbFile = path.resolve('server/database.json');
  const fixture = { id: 'audit-fixture', planter: 'Fixture', hacienda: 'Fixture', sector: 'North', areaHa: 2 };
  let rows = [fixture];
  let failed = false;
  const original = { existsSync: fs.existsSync, readFileSync: fs.readFileSync, writeFileSync: fs.writeFileSync };
  fs.existsSync = (file, ...args) => file === dbFile || original.existsSync(file, ...args);
  fs.readFileSync = (file, ...args) => {
    if (file !== dbFile) return original.readFileSync(file, ...args);
    if (failed) throw new Error('private driver details');
    return JSON.stringify(rows);
  };
  fs.writeFileSync = (file, data, ...args) => {
    if (file !== dbFile) return original.writeFileSync(file, data, ...args);
    rows = JSON.parse(data);
  };
  t.after(() => Object.assign(fs, original));

  const modules = {
    dotenv: 'export default { config() {} };',
    '../src/data/initialLots.js': 'export const INITIAL_LOTS = [];',
    '@supabase/supabase-js': 'export function createClient() { return { auth: { getUser: async () => ({ data: { user: { app_metadata: { role: "admin" } } } }) } }; }',
  };
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      return Object.hasOwn(modules, specifier)
        ? { url: 'data:text/javascript,' + encodeURIComponent(modules[specifier]), shortCircuit: true }
        : next(specifier, context);
    },
  });
  t.after(() => hooks.deregister());
  process.env.DB_ENGINE = 'json';
  process.env.SUPABASE_URL = 'http://127.0.0.1:1';
  process.env.SUPABASE_ANON_KEY = 'local-fixture';
  const { default: app } = await import('../server/index.js');
  const server = app.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await new Promise((resolve, reject) => server.once('listening', resolve).once('error', reject));
  const base = 'http://127.0.0.1:' + server.address().port;
  const request = (route, method = 'GET', body) => fetch(base + route, {
    method, headers: { Authorization: 'Bearer local-fixture', 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const dispatch = { scheduledDate: '2027-01-12', precision: 'exact', week: null, notes: 'Fixture' };
  const route = '/api/lots/audit-fixture/dispatch';

  assert.equal((await request(route, 'PATCH', { dispatch: { ...dispatch, scheduledDate: '2027-02-30' } })).status, 400);
  assert.equal((await request('/api/lots', 'POST', { ...fixture, unknownField: true })).status, 400);
  assert.equal((await request('/api/lots/missing/dispatch', 'PATCH', { dispatch })).status, 404);
  assert.equal((await request('/api/lots', 'POST', fixture)).status, 409);
  assert.equal((await request(route, 'PATCH', { dispatch })).status, 200);
  const reread = await request('/api/lots');
  assert.equal(reread.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await reread.json(), [{ ...fixture, dispatch }]);

  failed = true;
  const failure = await request('/api/lots');
  assert.equal(failure.status, 500);
  const error = await failure.json();
  assert.equal(error.error, 'Could not complete the lot request');
  assert.match(error.reference, /^[a-f\d-]{36}$/);
});
