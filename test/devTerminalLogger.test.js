import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { devTerminalLogger, MAX_TERMINAL_LOG_BYTES, terminalLogMiddleware } from '../server/devTerminalLogger.js';

function simulate(chunks, overrides = {}) {
  const req = Object.assign(new EventEmitter(), {
    method: 'POST',
    headers: { 'content-type': 'application/json', host: 'localhost:5173', origin: 'http://localhost:5173' },
    socket: { remoteAddress: '::1' },
    ...overrides,
  });
  const lines = [];
  let ends = 0;
  const res = { end() { ends++; } };
  terminalLogMiddleware((line) => lines.push(line))(req, res);
  for (const chunk of chunks) req.emit('data', Buffer.from(chunk));
  req.emit('end');
  assert.equal(ends, 1);
  return { status: res.statusCode, lines };
}

test('logger is development-only and sanitizes a valid log to one line', () => {
  assert.equal(devTerminalLogger().apply, 'serve');
  assert.equal(devTerminalLogger().configurePreviewServer, undefined);
  const result = simulate([JSON.stringify({ level: 'INFO', source: 'map', message: 'line\nnext\u001b' })]);
  assert.deepEqual(result, { status: 204, lines: ['[BROWSER-INFO] [] [map] line next '] });
});

test('malformed, oversized, and untrusted log requests never reach the terminal', () => {
  assert.deepEqual(simulate(['{']), { status: 400, lines: [] });
  assert.deepEqual(simulate(['x'.repeat(MAX_TERMINAL_LOG_BYTES), 'x']), { status: 413, lines: [] });
  assert.deepEqual(simulate(['{}'], { socket: { remoteAddress: '192.0.2.1' } }), { status: 403, lines: [] });
  assert.deepEqual(simulate(['{}'], { headers: { host: 'localhost:5173', origin: 'https://example.test' } }), { status: 403, lines: [] });
});
