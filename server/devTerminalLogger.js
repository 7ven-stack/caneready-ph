export const MAX_TERMINAL_LOG_BYTES = 16 * 1024;
const loopback = new Set(['localhost', '127.0.0.1', '[::1]']);
const loopbackPeers = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const levels = new Set(['INFO', 'WARN', 'ERROR']);
const allowedFields = new Set(['level', 'source', 'time', 'message', 'details']);
const sanitize = (value) => value.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ');

function isLocalOrigin(req) {
  if (!loopbackPeers.has(req.socket.remoteAddress)) return false;
  try {
    const origin = new URL(req.headers.origin);
    return loopback.has(origin.hostname) && ['http:', 'https:'].includes(origin.protocol) &&
      origin.host === req.headers.host && origin.origin === req.headers.origin;
  } catch {
    return false;
  }
}

export function terminalLogMiddleware(log = console.log) {
  return (req, res) => {
    const finish = (status) => { res.statusCode = status; res.end(); };
    if (!isLocalOrigin(req)) return finish(403);
    if (req.method !== 'POST') return finish(405);
    if (req.headers['content-type']?.split(';', 1)[0].trim().toLowerCase() !== 'application/json') return finish(415);
    if (Number(req.headers['content-length']) > MAX_TERMINAL_LOG_BYTES) return finish(413);
    const chunks = [];
    let size = 0;
    let rejected = false;
    req.on('data', (chunk) => {
      if (rejected) return;
      const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      size += bytes.length;
      if (size > MAX_TERMINAL_LOG_BYTES) {
        rejected = true;
        chunks.length = 0;
        finish(413);
      } else {
        chunks.push(bytes);
      }
    });
    req.on('error', () => {
      if (rejected) return;
      rejected = true;
      if (!res.writableEnded) finish(400);
    });
    req.on('end', () => {
      if (rejected) return;
      let payload;
      try {
        payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      } catch {
        return finish(400);
      }
      if (!payload || typeof payload !== 'object' || Array.isArray(payload) ||
          !Object.keys(payload).every((key) => allowedFields.has(key)) ||
          !levels.has(payload.level) || typeof payload.message !== 'string' ||
          ['source', 'time', 'details'].some((key) => payload[key] != null && typeof payload[key] !== 'string')) {
        return finish(400);
      }
      const time = sanitize(payload.time ?? '');
      const source = sanitize(payload.source ?? 'Browser');
      const message = sanitize(payload.message);
      const details = payload.details ? ' ' + sanitize(payload.details) : '';
      log(`[BROWSER-${payload.level}] [${time}] [${source}] ${message}${details}`);
      return finish(204);
    });
  };
}

export function devTerminalLogger() {
  return {
    name: 'caneready-dev-terminal-logger',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__terminal_log', terminalLogMiddleware());
    },
  };
}
