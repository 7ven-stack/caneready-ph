import assert from 'node:assert/strict';
import test from 'node:test';
import { createFallbackApi, validateFallbackLots } from '../src/services/fallbackApi.js';

test('production fallback defaults to same-origin HTTPS and rejects redirects', async () => {
  const requests = [];
  const request = createFallbackApi({
    origin: 'https://app.example.test',
    getSession: async () => ({ data: { session: { access_token: 'fixture' } } }),
    fetcher: async (url, options) => requests.push([url.href, options.headers.get('Authorization'), options.redirect]),
  });
  await request('/lots');
  assert.deepEqual(requests, [['https://app.example.test/api/lots', 'Bearer fixture', 'error']]);
});

test('unapproved destinations are rejected before session or network access', async () => {
  for (const configuredUrl of ['http://localhost:5000/api', 'https://other.example.test/api']) {
    const request = createFallbackApi({
      origin: 'https://app.example.test',
      configuredUrl,
      getSession: () => assert.fail('Unexpected credential access'),
      fetcher: () => assert.fail('Unexpected network access'),
    });
    await assert.rejects(request('/lots'), /Unapproved fallback API origin/);
  }
});

test('only arrays of structurally valid lot records reach the app', () => {
  const lot = { id: 'fixture-1', planter: 'Fixture', hacienda: 'Fixture', sector: 'North', areaHa: 2 };
  assert.deepEqual(validateFallbackLots([lot]), [lot]);
  for (const value of [{ lots: [lot] }, [null], [{ ...lot, areaHa: '2' }], [{ ...lot, dispatch: [] }]]) {
    assert.throws(() => validateFallbackLots(value), /Invalid fallback API lot response/);
  }
});
