// Runtime-independent request handling, shared by the Node server and the Cloudflare Worker.
import { createRouter } from './http.js';
import { storeRoutes } from './routes/store.js';
import { adminRoutes } from './routes/admin.js';
import { merchantRoutes } from './routes/merchant.js';
import { AppError } from './services/giftcards.js';
import { config } from './config.js';
import { demoLogins } from './services/seed-data.js';
import { all } from './db.js';

const router = createRouter();
storeRoutes(router);
adminRoutes(router);
merchantRoutes(router);
router.get('/api/health', () => ({ ok: true, demo: config.demo, time: new Date().toISOString() }));
router.get('/api/demo-info', () => {
  const logins = demoLogins(config.profile);
  // Same order as the brand logins, so login buttons and store names line up.
  const order = logins.brand.map(([u]) => u.split('@')[0]);
  const rank = (slug) => (order.includes(slug) ? order.indexOf(slug) : 99);
  const stores = all("SELECT slug, name FROM tenants WHERE status = 'active'").sort((a, b) => rank(a.slug) - rank(b.slug) || a.name.localeCompare(b.name));
  return { demo: config.demo, profile: config.profile, logins, stores };
});

export const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  'X-Frame-Options': 'SAMEORIGIN',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; script-src 'self'; connect-src 'self'; frame-ancestors 'self'",
};

/** Handle one API request. Returns { status, body } where body is a JSON-able value. */
export async function handleApi({ method, url, headers, ip, bodyText }) {
  try {
    const u = new URL(url, 'http://local');
    const m = router.match(method, u.pathname);
    if (!m) throw new AppError(404, 'Not found');
    let body = {};
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) && bodyText) {
      if (bodyText.length > 8 * 1024 * 1024) throw new AppError(413, 'Request too large');
      try { body = JSON.parse(bodyText); } catch { throw new AppError(400, 'Invalid JSON'); }
    }
    const out = await m.handler({ params: m.params, query: Object.fromEntries(u.searchParams), headers, ip, body });
    return { status: 200, body: out ?? { ok: true } };
  } catch (e) {
    // Storage quota errors (e.g. a hosting plan's daily row limit) get a clear 503 instead of a generic 500.
    if (!(e instanceof AppError) && /exceeded|daily .*limit|SQLITE_FULL/i.test(String(e?.message))) {
      console.error('storage limit', e.message);
      return { status: 503, body: { error: 'The demo has reached its daily hosting limit and will be back at 00:00 UTC.', code: 'DEMO_LIMIT' } };
    }
    const status = e instanceof AppError ? e.status : 500;
    if (status === 500) console.error(e);
    return { status, body: { error: status === 500 ? 'Something went wrong on our side. Please try again.' : e.message, code: e.code || 'ERROR' } };
  }
}

/** Map a page path to the HTML file that serves it (null = static file or 404). */
export function pageFor(pathname) {
  if (pathname === '/') return 'index.html';
  if (/^\/s\/[a-z0-9-]+\/?$/.test(pathname)) return 'store/index.html';
  if (pathname === '/admin' || pathname === '/admin/') return 'admin/index.html';
  if (pathname === '/mockpay') return 'shared/mockpay.html';
  if (pathname === '/docs' || pathname === '/docs/') return 'docs.html';
  if (pathname === '/tour' || pathname === '/tour/') return 'tour/index.html';
  return null;
}
