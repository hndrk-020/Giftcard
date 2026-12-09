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

// Demo data size. 1 = the full dataset (~525k rows written per seed, fine on Workers Paid).
// On the Workers Free plan (100k rows written/day) set DEMO_SCALE to 0.05 in wrangler.jsonc.
const DEMO_SCALE = 1;

export class GiftOS extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    setConfig({ demo: env.DEMO_MODE !== '0', profile: env.PROFILE || 'public' });
    if (!env.GIFTOS_MASTER_KEY) throw new Error('GIFTOS_MASTER_KEY secret is missing');
    setMasterKey(env.GIFTOS_MASTER_KEY);
    ctx.blockConcurrencyWhile(async () => {
      try { this.attach(); this.ensureSeeded(); this.failure = null; } catch (e) { this.failure = e; console.error('init failed', e.message); }
    });
  }
  attach() {
    const sql = this.sql, storage = this.ctx.storage;
    const clean = (p) => p.map((v) => (v === undefined ? null : typeof v === 'boolean' ? Number(v) : v));
    // Count rows read/written: the Workers Free plan allows 5M reads and 100k writes per day.
    const usage = (this.usage = { read: 0, written: 0 });
    const ex = (q, p) => { const c = sql.exec(q, ...clean(p)); const rows = c.toArray(); usage.read += c.rowsRead; usage.written += c.rowsWritten; return rows; };
    setDriver({
      one: (q, p) => ex(q, p)[0],
      all: (q, p) => ex(q, p),
      run: (q, p) => { ex(q, p); return {}; },
      exec: (q) => { sql.exec(q); },
      transaction: (fn) => storage.transactionSync(fn),
    });
  }
  ensureSeeded() {
    const has = this.sql.exec("SELECT count(*) n FROM tenants").one().n;
    if (!has) { seedDemo({ profile: this.env.PROFILE || 'public', scale: Number(this.env.DEMO_SCALE) || DEMO_SCALE }); console.log('seeded', JSON.stringify(this.usage)); }
    else this.sql.exec("UPDATE provider_configs SET config = replace(config, 'api.epay.example', 'api.provider.example') WHERE config LIKE '%api.epay.example%'");
  }
  async fetch(request) {
    // Workers Free allows 5M rows read / 100k written per day per account; past that, storage calls fail
    // until 00:00 UTC. Say so clearly instead of failing with an opaque error.
    if (this.failure) {
      try { this.attach(); this.ensureSeeded(); this.failure = null; }
      catch (e) { return limitResponse(e); }
    }
    const url = new URL(request.url);
    const u0 = { ...this.usage };
    let r;
    try { r = await handleApi({ method: request.method, url: url.pathname + url.search,
      headers: Object.fromEntries(request.headers), ip: request.headers.get('cf-connecting-ip') || '', bodyText: await request.text() }); }
    catch (e) { return limitResponse(e); }

    const rows = `r=${this.usage.read - u0.read};w=${this.usage.written - u0.written}`;
    return new Response(JSON.stringify(r.body), { status: r.status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-db-rows': rows, ...SECURITY_HEADERS } });
  }
}

function limitResponse(e) {
  const limit = /exceeded|daily .*limit|SQLITE_FULL/i.test(String(e?.message));
  return new Response(JSON.stringify({ error: limit ? 'The demo has reached its daily hosting limit and will be back at 00:00 UTC.' : 'Temporary error, please try again.', code: limit ? 'DEMO_LIMIT' : 'UNAVAILABLE' }),
    { status: 503, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'retry-after': '600', ...SECURITY_HEADERS } });
}

// One database per UTC day: a new day starts from fresh demo data without spending the daily write quota
// on deleting yesterday's rows. Old days are simply no longer used.
const today = () => new Date().toISOString().slice(0, 10);
const stub = (env) => env.GIFTOS.get(env.GIFTOS.idFromName(`demo-s${env.DEMO_SCALE || DEMO_SCALE}-${today()}`));

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      try { return await stub(env).fetch(request); } catch (e) { console.error('api unavailable', e.message); return limitResponse(e); }
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Not found', { status: 404 });
    const page = pageFor(url.pathname);
    const file = ASSETS[page ? '/' + page : url.pathname];
    if (!file) return new Response('{"error":"Not found"}', { status: 404, headers: { 'content-type': 'application/json', ...SECURITY_HEADERS } });
    const headers = { 'content-type': file.type, etag: file.etag, 'cache-control': page ? 'no-cache' : 'public, max-age=300', ...SECURITY_HEADERS };
    if (request.headers.get('if-none-match') === file.etag) return new Response(null, { status: 304, headers });
    return new Response(request.method === 'HEAD' ? null : file.body, { headers });
  },
  // Just after 00:00 UTC (when the free-plan quotas reset): create and seed the new day's demo database.
  async scheduled(_event, env) { await stub(env).fetch('https://warmup/api/health'); },
};
