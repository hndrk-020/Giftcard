// Node.js entry point: local development and self-hosting.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initNode } from './drivers/node-sqlite.js';
import { setConfig } from './config.js';
import { handleApi, pageFor, SECURITY_HEADERS } from './app.js';
import { tenantBySlugOrDomain } from './services/giftcards.js';
import { seedDemo } from './services/seed-data.js';

setConfig({ demo: process.env.DEMO_MODE === '1', profile: process.env.PROFILE || 'pitch', brandScanAllowPrivate: process.env.BRAND_SCAN_ALLOW_PRIVATE === '1' });
initNode();
if (process.env.AUTO_SEED === '1') seedDemo({ profile: process.env.PROFILE || 'pitch' });

const PUBLIC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public');
const PORT = Number(process.env.PORT || 3000);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.ico': 'image/x-icon' };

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
const notFound = (res) => { res.writeHead(404, { 'Content-Type': 'application/json', ...SECURITY_HEADERS }); res.end('{"error":"Not found"}'); };

http.createServer(async (req, res) => {
  const p = new URL(req.url, 'http://local').pathname;
  if (p.startsWith('/api/')) {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const r = await handleApi({ method: req.method, url: req.url, headers: req.headers,
      ip: (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim(), bodyText: Buffer.concat(chunks).toString('utf8') });
    res.writeHead(r.status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...SECURITY_HEADERS });
    return res.end(JSON.stringify(r.body));
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return notFound(res);
  // White-label: a custom domain mapped to a tenant serves that tenant's store at "/".
  const host = (req.headers.host || '').split(':')[0].toLowerCase();
  if (p === '/' && !['localhost', '127.0.0.1'].includes(host) && tenantBySlugOrDomain(host)) return sendFile(res, path.join(PUBLIC, 'store/index.html'));
  const page = pageFor(p);
  if (page) return sendFile(res, path.join(PUBLIC, page));
  const f = staticFile(p);
  return f ? sendFile(res, f) : notFound(res);
}).listen(PORT, () => {
  console.log(`GiftOS running on http://localhost:${PORT}${process.env.DEMO_MODE === '1' ? ' (public demo mode)' : ''}`);
  console.log(`  Walkthrough:        http://localhost:${PORT}/tour`);
  console.log(`  Admin & dashboard:  http://localhost:${PORT}/admin`);
});
