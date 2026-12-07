// Cloudflare Workers entry: static pages from ./public (bundled by build-assets.mjs) and the API inside one
// SQLite-backed Durable Object, which gives the same single-writer, transactional SQLite the Node
// version uses. Run `npm run deploy`; see README "Public demo on Cloudflare".
import { DurableObject } from 'cloudflare:workers';
import { setDriver } from '../server/db.js';
import { setMasterKey } from '../server/crypto.js';
import { setConfig } from '../server/config.js';
import { handleApi, pageFor, SECURITY_HEADERS } from '../server/app.js';
import { seedDemo } from '../server/services/seed-data.js';
import ASSETS from './assets.gen.js';

const DEMO_SCALE = 0.5;

export class GiftOS extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    setConfig({ demo: env.DEMO_MODE !== '0', profile: env.PROFILE || 'public' });
    if (!env.GIFTOS_MASTER_KEY) throw new Error('GIFTOS_MASTER_KEY secret is missing');
    setMasterKey(env.GIFTOS_MASTER_KEY);
    this.attach();
    ctx.blockConcurrencyWhile(async () => this.ensureSeeded());
  }
  attach() {
    const sql = this.sql, storage = this.ctx.storage;
    const clean = (p) => p.map((v) => (v === undefined ? null : typeof v === 'boolean' ? Number(v) : v));
    setDriver({
      one: (q, p) => sql.exec(q, ...clean(p)).toArray()[0],
      all: (q, p) => sql.exec(q, ...clean(p)).toArray(),
      run: (q, p) => { const c = sql.exec(q, ...clean(p)); c.toArray(); return { changes: c.rowsWritten }; },
      exec: (q) => { sql.exec(q); },
      transaction: (fn) => storage.transactionSync(fn),
    });
  }
  ensureSeeded() {
    const has = this.sql.exec("SELECT count(*) n FROM tenants").one().n;
    if (!has) seedDemo({ profile: this.env.PROFILE || 'public', scale: DEMO_SCALE });
    else this.sql.exec("UPDATE orders SET payment_provider = 'globadyme' WHERE payment_provider = 'mock'"); // PSP rename
  }
  async reset() {
    await this.ctx.storage.deleteAll();
    this.attach();
    this.ensureSeeded();
    return 'reset';
  }
  async fetch(request) {
    const url = new URL(request.url);
    const r = await handleApi({ method: request.method, url: url.pathname + url.search,
      headers: Object.fromEntries(request.headers), ip: request.headers.get('cf-connecting-ip') || '', bodyText: await request.text() });
    return new Response(JSON.stringify(r.body), { status: r.status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...SECURITY_HEADERS } });
  }
}

const stub = (env) => env.GIFTOS.get(env.GIFTOS.idFromName('main'));

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) return stub(env).fetch(request);
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Not found', { status: 404 });
    const page = pageFor(url.pathname);
    const file = ASSETS[page ? '/' + page : url.pathname];
    if (!file) return new Response('{"error":"Not found"}', { status: 404, headers: { 'content-type': 'application/json', ...SECURITY_HEADERS } });
    const headers = { 'content-type': file.type, etag: file.etag, 'cache-control': page ? 'no-cache' : 'public, max-age=300', ...SECURITY_HEADERS };
    if (request.headers.get('if-none-match') === file.etag) return new Response(null, { status: 304, headers });
    return new Response(request.method === 'HEAD' ? null : file.body, { headers });
  },
  // Nightly: wipe the public demo and seed it again.
  async scheduled(event, env) {
    if (event.cron !== '* * * * *') return void (await stub(env).reset());
    // TEMP self-test: exercise the API from inside Cloudflare and log the results.
    const call = async (path, body) => { const t0 = Date.now(); const r = await stub(env).fetch(new Request('https://selftest' + path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {})); const txt = await r.text(); console.log('SELFTEST', path, r.status, Date.now() - t0 + 'ms', txt.slice(0, 160)); if (r.status !== 200) throw new Error('SELFTEST ' + path + ' ' + r.status + ' ' + txt.slice(0, 200)); return txt; };
    await call('/api/demo-info');
    await call('/api/store/lumea');
    await call('/api/admin/login', { email: 'admin@giftos.dev', password: 'demo-admin-2026' });
  },
};
