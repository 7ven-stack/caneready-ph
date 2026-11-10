import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

test('document and API paths receive baseline headers without blocking existing resources', async () => {
  const config = JSON.parse(await readFile(new URL('../vercel.json', import.meta.url), 'utf8'));
  const rule = config.headers.find(({ source }) => source === '/(.*)');
  const headers = Object.fromEntries(rule.headers.map(({ key, value }) => [key.toLowerCase(), value]));
  for (const path of ['/', '/api/lots', '/assets/app.js']) {
    assert.match(path, new RegExp('^' + rule.source + '$'));
  }
  assert.equal(headers['x-frame-options'], 'DENY');
  assert.equal(headers['x-content-type-options'], 'nosniff');
  assert.equal(headers['referrer-policy'], 'strict-origin-when-cross-origin');
  const directives = Object.fromEntries(headers['content-security-policy'].split(';').map((part) => {
    const [key, ...value] = part.trim().split(/\s+/);
    return [key, value.join(' ')];
  }));
  assert.deepEqual(directives, {
    'frame-ancestors': "'none'",
    'object-src': "'none'",
    'base-uri': "'self'",
  });
});
