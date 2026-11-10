const loopbackHosts = new Set(['localhost', '127.0.0.1', '[::1]']);

export function createFallbackApi({ origin, development = false, configuredUrl, getSession, fetcher = globalThis.fetch }) {
  return async (endpoint, options = {}, timeoutMs = 2200) => {
    const app = new URL(origin);
    const base = new URL(configuredUrl || (development ? 'http://localhost:5000/api' : '/api'), app);
    const trustedDevHost = development && loopbackHosts.has(app.hostname) &&
      loopbackHosts.has(base.hostname) && ['http:', 'https:'].includes(base.protocol);
    if (base.username || base.password || base.search || base.hash ||
        (base.origin !== app.origin && !trustedDevHost) ||
        (!development && base.protocol !== 'https:')) {
      throw new Error('Unapproved fallback API origin.');
    }

    const url = new URL(base.href.replace(/\/$/, '') + endpoint);
    if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname.replace(/\/$/, '') + '/')) {
      throw new Error('Unapproved fallback API path.');
    }
    const headers = new Headers(options.headers);
    headers.delete('Authorization');
    const { data } = await getSession();
    if (data?.session?.access_token) headers.set('Authorization', `Bearer ${data.session.access_token}`);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetcher(url, { ...options, headers, signal: controller.signal, redirect: 'error' });
    } finally {
      clearTimeout(timer);
    }
  };
}

export function validateFallbackLots(value) {
  if (!Array.isArray(value) || !value.every((row) => {
    if (!row || typeof row !== 'object' || Array.isArray(row)) return false;
    const area = row.areaHa ?? row.area_ha;
    return typeof row.id === 'string' && row.id.length > 0 && row.id.length <= 32 &&
      typeof row.planter === 'string' && typeof row.hacienda === 'string' &&
      typeof row.sector === 'string' && typeof area === 'number' && Number.isFinite(area) && area >= 0 &&
      (row.dispatch == null || (typeof row.dispatch === 'object' && !Array.isArray(row.dispatch)));
  })) throw new Error('Invalid fallback API lot response.');
  return value;
}
