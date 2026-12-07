import { AppError } from './services/giftcards.js';

/** Tiny router: route(method, '/api/x/:id', handler). Handlers return a JSON-able value or throw AppError. */
export function createRouter() {
  const routes = [];
  const add = (method) => (pattern, handler) => {
    const keys = [];
    const rx = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '/?$');
    routes.push({ method, rx, keys, handler });
  };
  return {
    get: add('GET'), post: add('POST'), put: add('PUT'), patch: add('PATCH'), del: add('DELETE'),
    match(method, path) {
      for (const r of routes) {
        if (r.method !== method) continue;
        const m = path.match(r.rx);
        if (m) return { handler: r.handler, params: Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])])) };
      }
      return null;
    },
  };
}

/** Fixed-window in-memory rate limiter. Replace with Redis when running more than one instance. */
const buckets = new Map();
export function rateLimit(key, max, windowMs) {
  const t = Date.now();
  let b = buckets.get(key);
  if (!b || t > b.reset) { b = { n: 0, reset: t + windowMs }; buckets.set(key, b); }
  if (++b.n > max) throw new AppError(429, 'Too many attempts. Please wait a minute and try again.', 'RATE_LIMITED');
}
setInterval(() => { const t = Date.now(); for (const [k, b] of buckets) if (t > b.reset) buckets.delete(k); }, 60_000).unref();

export const cents = (v) => {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n)) throw new AppError(400, 'Invalid amount');
  return n;
};
export const required = (obj, ...keys) => {
  for (const k of keys) if (obj?.[k] == null || obj[k] === '') throw new AppError(400, `Missing field: ${k}`);
};
