import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import './db.js';
import { createRouter } from './http.js';
import { storeRoutes } from './routes/store.js';
import { adminRoutes } from './routes/admin.js';
import { merchantRoutes } from './routes/merchant.js';
import { AppError, tenantBySlugOrDomain } from './services/giftcards.js';

const PUBLIC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public');
const PORT = Number(process.env.PORT || 3000);

const router = createRouter();
storeRoutes(router);
adminRoutes(router);
merchantRoutes(router);
router.get('/api/health', () => ({ ok: true, time: new Date().toISOString() }));

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  'X-Frame-Options': 'SAMEORIGIN',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'self'",
};

function sendFile(res, file) {
  const ext = path.extname(file);
  res.writeHead(200, { 'Content-Type': TYPES[ext] || 'application/octet-stream', 'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=300', ...SECURITY_HEADERS });
  fs.createReadStream(file).pipe(res);
}

function staticFile(urlPath) {
  const p = path.normalize(path.join(PUBLIC, urlPath));
  if (!p.startsWith(PUBLIC)) return null;
  try { if (fs.statSync(p).isFile()) return p; } catch {}
  return null;
}

async function readBody(req) {
  const chunks = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > 8 * 1024 * 1024) throw new AppError(413, 'Request too large'); chunks.push(c); }
  if (!size) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw new AppError(400, 'Invalid JSON'); }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://local');
  const p = url.pathname;
  try {
    if (p.startsWith('/api/')) {
      const m = router.match(req.method, p);
      if (!m) throw new AppError(404, 'Not found');
      const ctx = { params: m.params, query: Object.fromEntries(url.searchParams), headers: req.headers,
        ip: (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim(),
        body: ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) ? await readBody(req) : {} };
      const out = await m.handler(ctx);
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...SECURITY_HEADERS });
      return res.end(JSON.stringify(out ?? { ok: true }));
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') throw new AppError(405, 'Method not allowed');

    // White-label: a custom domain mapped to a tenant serves that tenant's store at "/".
    const host = (req.headers.host || '').split(':')[0].toLowerCase();
    const domainTenant = !['localhost', '127.0.0.1'].includes(host) && tenantBySlugOrDomain(host);
    if (p === '/' && domainTenant) return sendFile(res, path.join(PUBLIC, 'store/index.html'));

    if (p === '/') return sendFile(res, path.join(PUBLIC, 'index.html'));
    if (/^\/s\/[a-z0-9-]+\/?$/.test(p)) return sendFile(res, path.join(PUBLIC, 'store/index.html'));
    if (p === '/admin' || p === '/admin/') return sendFile(res, path.join(PUBLIC, 'admin/index.html'));
    if (p === '/mockpay') return sendFile(res, path.join(PUBLIC, 'shared/mockpay.html'));
    if (p === '/docs' || p === '/docs/') return sendFile(res, path.join(PUBLIC, 'docs.html'));
    const f = staticFile(p);
    if (f) return sendFile(res, f);
    throw new AppError(404, 'Not found');
  } catch (e) {
    const status = e instanceof AppError ? e.status : 500;
    if (status === 500) console.error(e);
    res.writeHead(status, { 'Content-Type': 'application/json', ...SECURITY_HEADERS });
    res.end(JSON.stringify({ error: status === 500 ? 'Something went wrong on our side. Please try again.' : e.message, code: e.code || 'ERROR' }));
  }
});

server.listen(PORT, () => {
  console.log(`GiftOS running on http://localhost:${PORT}`);
  console.log(`  Store (Rituals demo):  http://localhost:${PORT}/s/rituals`);
  console.log(`  Admin & dashboard:     http://localhost:${PORT}/admin`);
});
