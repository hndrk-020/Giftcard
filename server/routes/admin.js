// Admin / back-office API. Platform admins see every tenant; tenant users only their own.
import { one, all, run, tx, now, json } from '../db.js';
import {
  hashPassword, verifyPassword, randomToken, sha256, newId, encrypt, decrypt, hmac, normalizeCode, formatCode, generatePin,
} from '../crypto.js';
import { rateLimit, cents, required } from '../http.js';
import { breakerState } from '../providers/epay.js';
import { dashboard } from '../services/stats.js';
import {
  AppError, tenantById, hydrateProduct, hydrateTenant, issueCard, obtainCode, findCardByCode, cardView, cardTransactions,
  addValue, setCardStatus, redeem, reverse, fulfillOrder, epayClientFor, audit,
} from '../services/giftcards.js';

import { config } from '../config.js';
import { scanBrand } from '../services/brandscan.js';

const ROLES = ['platform_admin', 'tenant_admin', 'tenant_staff'];
/** In the public demo, brand settings stay as seeded so the site cannot be turned into someone else's store. */
const demoReadOnly = (what) => {
  if (config.demo) throw new AppError(403, `${what} is read-only in the public demo. The live preview still shows your changes; run your own copy to save them.`, 'DEMO_READ_ONLY');
};

export function authenticate(req) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  if (!token) throw new AppError(401, 'Please sign in');
  const s = one('SELECT * FROM sessions WHERE token_hash = ?', sha256(token));
  if (!s || s.expires_at < now()) throw new AppError(401, 'Session expired, please sign in again');
  req.user = one('SELECT id, tenant_id, email, name, role FROM users WHERE id = ?', s.user_id);
  if (!req.user) throw new AppError(401, 'Please sign in');
}

const isPlatform = (req) => req.user.role === 'platform_admin';
/** Resolve which tenant a request acts on. allowAll: platform admin may pass none (= all tenants). */
function scope(req, { allowAll = false } = {}) {
  if (!isPlatform(req)) { req.tenantId = req.user.tenant_id; return req.tenantId; }
  const t = req.query.tenant || req.body?.tenant || null;
  if (!t && !allowAll) throw new AppError(400, 'Select a tenant first');
  if (t && !one('SELECT id FROM tenants WHERE id = ?', t)) throw new AppError(404, 'Tenant not found');
  req.tenantId = t;
  return t;
}
const requireRole = (req, ...roles) => { if (!roles.includes(req.user.role)) throw new AppError(403, 'You do not have permission for this action'); };
const adminOnly = (req) => requireRole(req, 'platform_admin', 'tenant_admin');

function cardForTenant(req, id) {
  const c = one('SELECT * FROM cards WHERE id = ?', id);
  if (!c || (!isPlatform(req) && c.tenant_id !== req.user.tenant_id)) throw new AppError(404, 'Card not found');
  req.tenantId = c.tenant_id;
  return c;
}
function productForTenant(req, id) {
  const p = one('SELECT * FROM products WHERE id = ?', id);
  if (!p || (!isPlatform(req) && p.tenant_id !== req.user.tenant_id)) throw new AppError(404, 'Product not found');
  req.tenantId = p.tenant_id;
  return hydrateProduct(p);
}

const PRODUCT_FIELDS = ['name', 'description', 'category', 'design', 'image_data', 'denominations', 'allow_custom', 'min_amount', 'max_amount',
  'code_source', 'epay_product_id', 'low_stock_threshold', 'validity_months', 'active', 'sort'];
function productValues(b, base = {}) {
  const p = { ...base };
  for (const f of PRODUCT_FIELDS) if (b[f] !== undefined) p[f] = b[f];
  if (!p.name) throw new AppError(400, 'Name is required');
  if (!['internal', 'pool', 'epay'].includes(p.code_source)) throw new AppError(400, 'Invalid code source');
  if (p.code_source === 'epay' && !p.epay_product_id) throw new AppError(400, 'Provider product code (EAN) is required for code-provider cards');
  p.denominations = (p.denominations || []).map(cents).filter((x) => x > 0).sort((a, b) => a - b);
  p.min_amount = cents(p.min_amount ?? 500); p.max_amount = cents(p.max_amount ?? 50000);
  if (p.min_amount > p.max_amount) throw new AppError(400, 'Minimum amount is higher than maximum');
  return p;
}

export function adminRoutes(r) {
  /* ---------------- auth ---------------- */
  r.post('/api/admin/login', (req) => {
    rateLimit(`login:${req.ip}`, 10, 60_000);
    const { email, password } = req.body || {};
    const u = one('SELECT * FROM users WHERE email = ?', String(email || '').toLowerCase().trim());
    if (!u || !verifyPassword(String(password || ''), u.password_hash)) throw new AppError(401, 'Email or password is incorrect');
    const token = randomToken();
    run('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?,?,?)', sha256(token), u.id, new Date(Date.now() + 12 * 3600e3).toISOString());
    run('UPDATE users SET last_login_at = ? WHERE id = ?', now(), u.id);
    req.user = u; req.tenantId = u.tenant_id; audit(req, 'login');
    return { token };
  });
  r.post('/api/admin/logout', (req) => {
    const token = (req.headers.authorization || '').slice(7);
    run('DELETE FROM sessions WHERE token_hash = ?', sha256(token));
    return { ok: true };
  });
  r.get('/api/admin/me', (req) => {
    authenticate(req);
    const tenants = isPlatform(req) ? all('SELECT id, name, slug FROM tenants ORDER BY name') : all('SELECT id, name, slug FROM tenants WHERE id = ?', req.user.tenant_id);
    return { user: req.user, tenants };
  });

  /* ---------------- dashboard ---------------- */
  r.get('/api/admin/stats', (req) => {
    authenticate(req);
    return dashboard({ tenantId: scope(req, { allowAll: true }), from: req.query.from, to: req.query.to });
  });

  /* ---------------- tenants / branding ---------------- */
  // Import a starting theme from a public website. Nothing is saved: the editor shows the result to review.
  r.post('/api/admin/brand-scan', async (req) => {
    authenticate(req); adminOnly(req);
    rateLimit(`brandscan:${req.user.id}`, 8, 60_000);
    rateLimit(`brandscan-ip:${req.ip}`, 20, 60_000);
    required(req.body, 'url');
    const result = await scanBrand(req.body.url, { allowPrivate: config.brandScanAllowPrivate });
    audit(req, 'brand.scan', null, { url: result.url });
    return result;
  });
  r.get('/api/admin/tenants', (req) => {
    authenticate(req);
    const rows = isPlatform(req) ? all('SELECT * FROM tenants ORDER BY name') : all('SELECT * FROM tenants WHERE id = ?', req.user.tenant_id);
    return rows.map(hydrateTenant);
  });
  r.post('/api/admin/tenants', (req) => {
    authenticate(req); requireRole(req, 'platform_admin'); demoReadOnly('Creating tenants');
    const { name, slug, theme = {}, settings = {}, adminEmail, adminPassword } = req.body || {};
    required(req.body, 'name', 'slug');
    if (!/^[a-z0-9-]{2,40}$/.test(slug)) throw new AppError(400, 'Slug may only contain lowercase letters, digits and dashes');
    if (one('SELECT id FROM tenants WHERE slug = ?', slug)) throw new AppError(409, 'Slug already in use');
    const id = newId('ten');
    tx(() => {
      run('INSERT INTO tenants (id, slug, name, theme, settings, domains, created_at) VALUES (?,?,?,?,?,?,?)', id, slug, name,
        JSON.stringify({ wordmark: name, ...theme }), JSON.stringify({ currency: 'EUR', validityMonths: 24, ...settings }), '[]', now());
      if (adminEmail) {
        if (!adminPassword || adminPassword.length < 10) throw new AppError(400, 'Admin password must be at least 10 characters');
        run('INSERT INTO users (id, tenant_id, email, name, role, password_hash, created_at) VALUES (?,?,?,?,?,?,?)',
          newId('usr'), id, adminEmail.toLowerCase(), `${name} admin`, 'tenant_admin', hashPassword(adminPassword), now());
      }
    });
    req.tenantId = id; audit(req, 'tenant.create', id, { name, slug });
    return tenantById(id);
  });
  r.patch('/api/admin/tenants/:id', (req) => {
    authenticate(req); adminOnly(req); demoReadOnly('Branding');
    if (!isPlatform(req) && req.params.id !== req.user.tenant_id) throw new AppError(404, 'Tenant not found');
    const t = tenantById(req.params.id);
    if (!t) throw new AppError(404, 'Tenant not found');
    const b = req.body || {};
    const theme = b.theme ? { ...t.theme, ...b.theme } : t.theme;
    if (b.theme) {
      if (theme.logo != null && (typeof theme.logo !== 'string' || !/^data:image\/(png|jpeg|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/.test(theme.logo) || theme.logo.length > 420_000)) throw new AppError(400, 'The logo must be a PNG, JPG, WebP or SVG image of at most 300 KB');
      theme.fontImport = (Array.isArray(theme.fontImport) ? theme.fontImport : []).filter((u) => typeof u === 'string' && /^https:\/\/fonts\.googleapis\.com\/css2\?[\w=&:;@.,+%-]+$/.test(u)).slice(0, 2);
      if (theme.sourceUrl != null) theme.sourceUrl = String(theme.sourceUrl).slice(0, 300);
    }
    const settings = b.settings ? { ...t.settings, ...b.settings } : t.settings;
    const domains = Array.isArray(b.domains) ? b.domains.map((d) => String(d).trim().toLowerCase()).filter(Boolean) : t.domains;
    const status = isPlatform(req) && b.status ? b.status : t.status;
    run('UPDATE tenants SET name = ?, theme = ?, settings = ?, domains = ?, status = ? WHERE id = ?',
      b.name || t.name, JSON.stringify(theme), JSON.stringify(settings), JSON.stringify(domains), status, t.id);
    req.tenantId = t.id; audit(req, 'tenant.update', t.id, Object.keys(b));
    return tenantById(t.id);
  });

  /* ---------------- products (card designs) ---------------- */
  r.get('/api/admin/products', (req) => {
    authenticate(req);
    const t = scope(req, { allowAll: true });
    return all(`SELECT p.*, t.name tenant_name,
        (SELECT COUNT(*) FROM code_pool cp WHERE cp.product_id = p.id AND cp.status = 'available') pool_available,
        (SELECT COUNT(*) FROM cards c WHERE c.product_id = p.id) cards_issued
      FROM products p JOIN tenants t ON t.id = p.tenant_id ${t ? 'WHERE p.tenant_id = ?' : ''} ORDER BY t.name, p.sort, p.created_at`, ...(t ? [t] : []))
      .map(hydrateProduct);
  });
  r.post('/api/admin/products', (req) => {
    authenticate(req); adminOnly(req); demoReadOnly('Card designs');
    const tenantId = scope(req);
    const p = productValues(req.body || {}, { code_source: 'internal', validity_months: 24, allow_custom: 1, active: 1, sort: 0, low_stock_threshold: 50 });
    const id = newId('prd');
    run(`INSERT INTO products (id, tenant_id, name, description, category, design, image_data, denominations, allow_custom, min_amount, max_amount,
         code_source, epay_product_id, low_stock_threshold, validity_months, active, sort, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      id, tenantId, p.name, p.description || '', p.category || 'General', JSON.stringify(p.design || {}), p.image_data || null,
      JSON.stringify(p.denominations), p.allow_custom ? 1 : 0, p.min_amount, p.max_amount, p.code_source, p.epay_product_id || null,
      p.low_stock_threshold | 0, p.validity_months | 0 || 24, p.active ? 1 : 0, p.sort | 0, now());
    audit(req, 'product.create', id, { name: p.name });
    return hydrateProduct(one('SELECT * FROM products WHERE id = ?', id));
  });
  r.patch('/api/admin/products/:id', (req) => {
    authenticate(req); adminOnly(req); demoReadOnly('Card designs');
    const cur = productForTenant(req, req.params.id);
    const p = productValues(req.body || {}, cur);
    run(`UPDATE products SET name=?, description=?, category=?, design=?, image_data=?, denominations=?, allow_custom=?, min_amount=?, max_amount=?,
         code_source=?, epay_product_id=?, low_stock_threshold=?, validity_months=?, active=?, sort=? WHERE id=?`,
      p.name, p.description || '', p.category || 'General', JSON.stringify(p.design || {}), p.image_data || null, JSON.stringify(p.denominations),
      p.allow_custom ? 1 : 0, p.min_amount, p.max_amount, p.code_source, p.epay_product_id || null, p.low_stock_threshold | 0,
      p.validity_months | 0 || 24, p.active ? 1 : 0, p.sort | 0, cur.id);
    audit(req, 'product.update', cur.id, Object.keys(req.body || {}));
    return hydrateProduct(one('SELECT * FROM products WHERE id = ?', cur.id));
  });

  /* ---------------- gift cards ---------------- */
  r.get('/api/admin/cards', (req) => {
    authenticate(req);
    const t = scope(req, { allowAll: true });
    const { q = '', status = '', page = '1' } = req.query;
    const where = [], p = [];
    if (t) { where.push('c.tenant_id = ?'); p.push(t); }
    if (status) { where.push('c.status = ?'); p.push(status); }
    const qq = q.trim();
    if (qq) {
      const norm = normalizeCode(qq);
      if (norm.length >= 12) { where.push('c.code_hmac = ?'); p.push(hmac(norm)); }
      else if (/^[A-Z0-9]{4}$/i.test(qq)) { where.push('c.code_last4 = ?'); p.push(qq.toUpperCase()); }
      else { where.push('(c.recipient_email LIKE ? OR o.buyer_email LIKE ? OR o.number LIKE ? OR c.id = ?)'); p.push(`%${qq}%`, `%${qq}%`, `%${qq}%`, qq); }
    }
    const W = where.length ? 'WHERE ' + where.join(' AND ') : '';
    const limit = 25, offset = (Math.max(1, +page) - 1) * limit;
    const total = one(`SELECT COUNT(*) n FROM cards c LEFT JOIN orders o ON o.id = c.order_id ${W}`, ...p).n;
    const rows = all(`SELECT c.id, c.code_last4, c.initial_value, c.balance, c.status, c.source, c.issued_at, c.expires_at, c.recipient_email,
        p.name product, t.name tenant, o.number order_number, o.buyer_email
      FROM cards c LEFT JOIN products p ON p.id = c.product_id JOIN tenants t ON t.id = c.tenant_id LEFT JOIN orders o ON o.id = c.order_id
      ${W} ORDER BY c.issued_at DESC LIMIT ? OFFSET ?`, ...p, limit, offset);
    return { total, page: +page, pages: Math.ceil(total / limit), rows };
  });
  r.get('/api/admin/cards/:id', (req) => {
    authenticate(req);
    const c = cardForTenant(req, req.params.id);
    const o = c.order_id ? one('SELECT id, number, buyer_email, buyer_name, total, status, created_at FROM orders WHERE id = ?', c.order_id) : null;
    return { card: { ...cardView(c), source: c.source, externalRef: c.external_ref, recipientEmail: c.recipient_email, deliveryDate: c.delivery_date, failedPinAttempts: c.failed_pin_attempts, tenantId: c.tenant_id },
      order: o, transactions: cardTransactions(c.id), emails: all('SELECT to_email, subject, send_at, status FROM outbox WHERE card_id = ? ORDER BY created_at DESC', c.id) };
  });
  r.post('/api/admin/cards/:id/reveal', (req) => {
    authenticate(req); adminOnly(req);
    const c = cardForTenant(req, req.params.id);
    audit(req, 'card.reveal_code', c.id);
    return { code: formatCode(decrypt(c.code_enc)), pin: c.pin_enc ? decrypt(c.pin_enc) : null };
  });
  r.post('/api/admin/cards/:id/value', (req) => {
    authenticate(req); adminOnly(req);
    const c = cardForTenant(req, req.params.id);
    const amount = cents(req.body?.amount);
    const type = amount > 0 ? 'topup' : 'adjust';
    if (!req.body?.reason) throw new AppError(400, 'Please give a reason (shown in the audit log)');
    const res = addValue({ card: c, amount, actor: req.user.email, reference: req.body.reason, type });
    audit(req, `card.${type}`, c.id, { amount, reason: req.body.reason });
    return res;
  });
  r.post('/api/admin/cards/:id/status', (req) => {
    authenticate(req); adminOnly(req);
    const c = cardForTenant(req, req.params.id);
    const card = setCardStatus({ card: c, status: req.body?.status, actor: req.user.email });
    audit(req, 'card.status', c.id, { status: req.body?.status });
    return { card };
  });
  r.post('/api/admin/cards/:id/extend', (req) => {
    authenticate(req); adminOnly(req);
    const c = cardForTenant(req, req.params.id);
    const months = Math.max(1, Math.min(60, req.body?.months | 0 || 12));
    const base = c.expires_at > now() ? c.expires_at : now();
    const d = new Date(base); d.setUTCMonth(d.getUTCMonth() + months);
    run(`UPDATE cards SET expires_at = ?, status = CASE WHEN status = 'expired' THEN 'active' ELSE status END WHERE id = ?`, d.toISOString(), c.id);
    audit(req, 'card.extend', c.id, { months });
    return { expiresAt: d.toISOString() };
  });
  r.post('/api/admin/cards/:id/resend', (req) => {
    authenticate(req);
    const c = cardForTenant(req, req.params.id);
    const to = req.body?.email || c.recipient_email || one('SELECT buyer_email FROM orders WHERE id = ?', c.order_id)?.buyer_email;
    if (!to) throw new AppError(400, 'No email address known for this card');
    run('INSERT INTO outbox (id, tenant_id, card_id, to_email, subject, body, send_at, created_at) VALUES (?,?,?,?,?,?,?,?)',
      newId('mail'), c.tenant_id, c.id, to, 'Your gift card (resent)', `Gift card ending ${c.code_last4}`, now(), now());
    audit(req, 'card.resend', c.id, { to });
    return { ok: true, to };
  });

  /** Create cards with value directly — B2B / corporate orders, customer service, promotions. */
  r.post('/api/admin/cards/issue', async (req) => {
    authenticate(req); adminOnly(req);
    const tenantId = scope(req);
    const b = req.body || {};
    const product = productForTenant(req, b.productId);
    if (product.tenant_id !== tenantId) throw new AppError(400, 'Product belongs to another tenant');
    const amount = cents(b.amount), qty = Math.max(1, Math.min(5000, b.quantity | 0 || 1));
    if (amount <= 0) throw new AppError(400, 'Enter a value for the cards');
    const tenant = tenantById(tenantId);
    if (product.code_source === 'pool') {
      const avail = one(`SELECT COUNT(*) n FROM code_pool WHERE product_id = ? AND status='available'`, product.id).n;
      if (avail < qty) throw new AppError(409, `Only ${avail} codes left in the pool for this design`);
    }
    let orderId = null;
    if (b.invoiceTo) {
      orderId = newId('ord');
      const number = `B2B-${Date.now().toString().slice(-7)}`;
      run(`INSERT INTO orders (id, tenant_id, number, access_token, buyer_email, buyer_name, items, total, status, payment_provider, payment_method, channel, created_at, paid_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, orderId, tenantId, number, randomToken(18), b.invoiceTo.toLowerCase(), b.company || null,
        JSON.stringify([{ productId: product.id, productName: product.name, amount, qty }]), amount * qty, 'paid', 'invoice', 'invoice', 'b2b', now(), now());
    }
    const out = [];
    for (let i = 0; i < qty; i++) {
      const sourced = await obtainCode(product, amount, `${b.reference || 'issue'}-${Date.now()}-${i}`);
      const { card, code, pin } = issueCard({ tenant, product, amount, sourced, orderId, channel: 'b2b', actor: req.user.email,
        recipient: { email: b.recipientEmail, name: b.recipientName, message: b.message }, source: sourced.source === 'internal' ? 'bulk' : sourced.source });
      out.push({ id: card.id, code: formatCode(code), pin, value: amount, expires: card.expires_at.slice(0, 10) });
    }
    audit(req, 'cards.issue', product.id, { qty, amount, reference: b.reference });
    return { issued: out.length, cards: out };
  });

  /* ---------------- code pools ---------------- */
  r.get('/api/admin/pools', (req) => {
    authenticate(req);
    const t = scope(req, { allowAll: true });
    const products = all(`SELECT p.id, p.name, p.code_source, p.low_stock_threshold, t.name tenant,
        (SELECT COUNT(*) FROM code_pool c WHERE c.product_id = p.id AND c.status='available') available,
        (SELECT COUNT(*) FROM code_pool c WHERE c.product_id = p.id AND c.status='assigned') assigned
      FROM products p JOIN tenants t ON t.id = p.tenant_id ${t ? 'WHERE p.tenant_id = ?' : ''} ORDER BY p.code_source DESC, p.name`, ...(t ? [t] : []));
    const batches = all(`SELECT b.*, p.name product FROM code_batches b JOIN products p ON p.id = b.product_id ${t ? 'WHERE b.tenant_id = ?' : ''} ORDER BY b.created_at DESC LIMIT 50`, ...(t ? [t] : []));
    return { products, batches };
  });
  r.post('/api/admin/pools/upload', (req) => {
    authenticate(req); adminOnly(req);
    const b = req.body || {};
    const product = productForTenant(req, b.productId);
    const lines = String(b.csv || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (!lines.length) throw new AppError(400, 'The file is empty');
    if (lines.length > 100000) throw new AppError(400, 'Upload at most 100,000 codes per file');
    const sep = lines[0].includes(';') ? ';' : ',';
    let rows = lines.map((l) => l.split(sep).map((x) => x.trim().replace(/^"|"$/g, '')));
    if (/code/i.test(rows[0][0])) rows = rows.slice(1); // header row
    const batchId = newId('bat');
    let added = 0, dupes = 0; const invalid = [];
    tx(() => {
      run('INSERT INTO code_batches (id, tenant_id, product_id, filename, count, created_by, created_at) VALUES (?,?,?,?,?,?,?)',
        batchId, product.tenant_id, product.id, b.filename || 'upload.csv', 0, req.user.email, now());
      rows.forEach((cols, i) => {
        const code = normalizeCode(cols[0]);
        if (code.length < 8 || code.length > 40) { invalid.push(i + 1); return; }
        const h = hmac(code);
        if (one('SELECT 1 FROM code_pool WHERE tenant_id = ? AND code_hmac = ?', product.tenant_id, h)
          || one('SELECT 1 FROM cards WHERE tenant_id = ? AND code_hmac = ?', product.tenant_id, h)) { dupes++; return; }
        const value = cols[2] ? Math.round(parseFloat(cols[2].replace(',', '.')) * 100) : null;
        run('INSERT INTO code_pool (id, tenant_id, product_id, batch_id, code_enc, code_hmac, pin_enc, face_value, created_at) VALUES (?,?,?,?,?,?,?,?,?)',
          newId('pc'), product.tenant_id, product.id, batchId, encrypt(code), h, cols[1] ? encrypt(cols[1]) : null, value, now());
        added++;
      });
      run('UPDATE code_batches SET count = ?, duplicates = ? WHERE id = ?', added, dupes, batchId);
    });
    audit(req, 'pool.upload', product.id, { added, dupes, invalid: invalid.length, filename: b.filename });
    return { batchId, added, duplicates: dupes, invalid: invalid.slice(0, 20), invalidCount: invalid.length };
  });

  /* ---------------- orders ---------------- */
  r.get('/api/admin/orders', (req) => {
    authenticate(req);
    const t = scope(req, { allowAll: true });
    const { q = '', status = '', page = '1' } = req.query;
    const where = [], p = [];
    if (t) { where.push('o.tenant_id = ?'); p.push(t); }
    if (status) { where.push('o.status = ?'); p.push(status); }
    if (q) { where.push('(o.number LIKE ? OR o.buyer_email LIKE ? OR o.buyer_name LIKE ?)'); p.push(`%${q}%`, `%${q}%`, `%${q}%`); }
    const W = where.length ? 'WHERE ' + where.join(' AND ') : '';
    const limit = 25, offset = (Math.max(1, +page) - 1) * limit;
    const total = one(`SELECT COUNT(*) n FROM orders o ${W}`, ...p).n;
    const rows = all(`SELECT o.id, o.number, o.buyer_email, o.buyer_name, o.total, o.status, o.channel, o.payment_method, o.created_at, t.name tenant,
        (SELECT COUNT(*) FROM cards c WHERE c.order_id = o.id) cards
      FROM orders o JOIN tenants t ON t.id = o.tenant_id ${W} ORDER BY o.created_at DESC LIMIT ? OFFSET ?`, ...p, limit, offset);
    return { total, page: +page, pages: Math.ceil(total / limit), rows };
  });
  r.get('/api/admin/orders/:id', (req) => {
    authenticate(req);
    const o = one('SELECT * FROM orders WHERE id = ?', req.params.id);
    if (!o || (!isPlatform(req) && o.tenant_id !== req.user.tenant_id)) throw new AppError(404, 'Order not found');
    const cards = all('SELECT * FROM cards WHERE order_id = ?', o.id).map((c) => ({ ...cardView(c), id: c.id }));
    return { order: { ...o, items: json(o.items, []), access_token: undefined }, cards };
  });
  r.post('/api/admin/orders/:id/refund', (req) => {
    authenticate(req); adminOnly(req);
    const o = one('SELECT * FROM orders WHERE id = ?', req.params.id);
    if (!o || (!isPlatform(req) && o.tenant_id !== req.user.tenant_id)) throw new AppError(404, 'Order not found');
    if (o.status !== 'paid') throw new AppError(400, 'Only paid orders can be refunded');
    const cards = all('SELECT * FROM cards WHERE order_id = ?', o.id);
    const used = cards.filter((c) => c.balance < c.initial_value);
    if (used.length) throw new AppError(409, `${used.length} card(s) in this order have already been used. Refund the remaining balance manually.`);
    tx(() => {
      for (const c of cards) setCardStatus({ card: c, status: 'void', actor: req.user.email });
      run(`UPDATE orders SET status = 'refunded' WHERE id = ?`, o.id);
    });
    req.tenantId = o.tenant_id; audit(req, 'order.refund', o.id, { total: o.total });
    return { ok: true, voided: cards.length };
  });
  r.post('/api/admin/orders/:id/fulfil', async (req) => {
    authenticate(req); adminOnly(req);
    const o = one('SELECT * FROM orders WHERE id = ?', req.params.id);
    if (!o || (!isPlatform(req) && o.tenant_id !== req.user.tenant_id)) throw new AppError(404, 'Order not found');
    await fulfillOrder(o.id);
    req.tenantId = o.tenant_id; audit(req, 'order.fulfil_retry', o.id);
    return { cards: one('SELECT COUNT(*) n FROM cards WHERE order_id = ?', o.id).n };
  });

  /* ---------------- store terminal (POS redemption for shop staff) ---------------- */
  r.post('/api/admin/terminal/lookup', (req) => {
    authenticate(req);
    const t = scope(req);
    const c = findCardByCode(t, req.body?.code);
    if (!c) throw new AppError(404, 'No card found for this code');
    return { card: { ...cardView(c), id: c.id }, transactions: cardTransactions(c.id).slice(0, 5) };
  });
  r.post('/api/admin/terminal/redeem', (req) => {
    authenticate(req);
    const t = scope(req);
    const c = findCardByCode(t, req.body?.code);
    if (!c) throw new AppError(404, 'No card found for this code');
    const res = redeem({ card: c, amount: cents(req.body.amount), channel: 'pos', reference: req.body.reference || `Store ${req.user.name}`,
      actor: req.user.email, idempotencyKey: req.body.idempotencyKey, allowPartial: !!req.body.allowPartial });
    audit(req, 'card.redeem', c.id, { amount: req.body.amount });
    return { ...res, card: cardView(res.card) };
  });
  r.post('/api/admin/terminal/reverse', (req) => {
    authenticate(req);
    const t = scope(req);
    const res = reverse({ tenantId: t, transactionId: req.body?.transactionId, actor: req.user.email, channel: 'pos', reason: 'Till void' });
    audit(req, 'card.reverse', res.card.id, { transaction: req.body?.transactionId });
    return { ...res, card: cardView(res.card) };
  });

  /* ---------------- integrations: ePay, API keys ---------------- */
  r.get('/api/admin/integrations', (req) => {
    authenticate(req);
    const t = scope(req);
    const row = one(`SELECT * FROM provider_configs WHERE tenant_id = ? AND provider = 'epay'`, t);
    const cfg = json(row?.config, { mode: 'mock' });
    const { password_enc, ...safe } = cfg;
    return {
      epay: { enabled: !!row?.enabled, ...safe, hasPassword: !!password_enc, lastTestAt: row?.last_test_at, lastTestStatus: row?.last_test_status, breaker: breakerState(t) },
      epayProducts: all(`SELECT id, name, epay_product_id FROM products WHERE tenant_id = ? AND code_source = 'epay'`, t),
      log: all('SELECT * FROM provider_log WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 25', t),
      apiKeys: all('SELECT id, name, prefix, scopes, created_at, last_used_at, revoked_at FROM api_keys WHERE tenant_id = ? ORDER BY created_at DESC', t),
      outbox: all('SELECT to_email, subject, send_at, status, created_at FROM outbox WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 10', t),
    };
  });
  r.put('/api/admin/integrations/epay', (req) => {
    authenticate(req); adminOnly(req); demoReadOnly('The code provider configuration');
    const t = scope(req);
    const b = req.body || {};
    const cur = json(one(`SELECT config FROM provider_configs WHERE tenant_id = ? AND provider = 'epay'`, t)?.config, {});
    if (!['mock', 'sandbox', 'live'].includes(b.mode || 'mock')) throw new AppError(400, 'Invalid mode');
    const cfg = { mode: b.mode || 'mock', endpoint: b.endpoint || '', terminalId: b.terminalId || '', retailerId: b.retailerId || '',
      username: b.username || '', timeoutMs: Math.max(1000, b.timeoutMs | 0 || 8000), maxRetries: Math.min(5, Math.max(0, b.maxRetries ?? 2)),
      mockFailureRate: Math.min(1, Math.max(0, Number(b.mockFailureRate) || 0)),
      password_enc: b.password ? encrypt(b.password) : cur.password_enc };
    run(`INSERT INTO provider_configs (tenant_id, provider, enabled, config) VALUES (?, 'epay', ?, ?)
         ON CONFLICT(tenant_id, provider) DO UPDATE SET enabled = excluded.enabled, config = excluded.config`, t, b.enabled ? 1 : 0, JSON.stringify(cfg));
    audit(req, 'epay.configure', t, { mode: cfg.mode, enabled: !!b.enabled });
    return { ok: true };
  });
  r.post('/api/admin/integrations/epay/test', async (req) => {
    authenticate(req); adminOnly(req);
    const t = scope(req);
    let status, result;
    try { result = await epayClientFor(t).ping(); status = 'ok'; } catch (e) { status = 'error: ' + e.message; result = { error: e.message }; }
    run(`INSERT INTO provider_configs (tenant_id, provider, enabled, config, last_test_at, last_test_status) VALUES (?, 'epay', 0, '{"mode":"mock"}', ?, ?)
         ON CONFLICT(tenant_id, provider) DO UPDATE SET last_test_at = excluded.last_test_at, last_test_status = excluded.last_test_status`, t, now(), status);
    return { status, result };
  });

  r.post('/api/admin/apikeys', (req) => {
    authenticate(req); adminOnly(req);
    const t = scope(req);
    required(req.body, 'name');
    const key = `gk_live_${randomToken(24)}`;
    const scopes = Array.isArray(req.body.scopes) && req.body.scopes.length ? req.body.scopes : ['balance', 'redeem', 'refund'];
    run('INSERT INTO api_keys (id, tenant_id, name, prefix, key_hash, scopes, created_at) VALUES (?,?,?,?,?,?,?)',
      newId('key'), t, req.body.name, key.slice(0, 12), sha256(key), JSON.stringify(scopes), now());
    audit(req, 'apikey.create', null, { name: req.body.name });
    return { key };
  });
  r.del('/api/admin/apikeys/:id', (req) => {
    authenticate(req); adminOnly(req);
    const t = scope(req);
    run('UPDATE api_keys SET revoked_at = ? WHERE id = ? AND tenant_id = ?', now(), req.params.id, t);
    audit(req, 'apikey.revoke', req.params.id);
    return { ok: true };
  });

  /* ---------------- users & audit ---------------- */
  r.get('/api/admin/users', (req) => {
    authenticate(req);
    const t = scope(req, { allowAll: true });
    return all(`SELECT u.id, u.email, u.name, u.role, u.last_login_at, u.created_at, t.name tenant FROM users u LEFT JOIN tenants t ON t.id = u.tenant_id
      ${t ? 'WHERE u.tenant_id = ?' : ''} ORDER BY u.created_at`, ...(t ? [t] : []));
  });
  r.post('/api/admin/users', (req) => {
    authenticate(req); adminOnly(req); demoReadOnly('Team management');
    const t = scope(req);
    const { email, name, role = 'tenant_staff', password } = req.body || {};
    required(req.body, 'email', 'name', 'password');
    if (!['tenant_admin', 'tenant_staff'].includes(role)) throw new AppError(400, 'Invalid role');
    if (String(password).length < 10) throw new AppError(400, 'Password must be at least 10 characters');
    if (one('SELECT id FROM users WHERE email = ?', email.toLowerCase())) throw new AppError(409, 'A user with this email already exists');
    run('INSERT INTO users (id, tenant_id, email, name, role, password_hash, created_at) VALUES (?,?,?,?,?,?,?)',
      newId('usr'), t, email.toLowerCase(), name, role, hashPassword(password), now());
    audit(req, 'user.create', null, { email, role });
    return { ok: true };
  });
  r.get('/api/admin/audit', (req) => {
    authenticate(req);
    const t = scope(req, { allowAll: true });
    return all(`SELECT a.*, t.name tenant FROM audit_log a LEFT JOIN tenants t ON t.id = a.tenant_id ${t ? 'WHERE a.tenant_id = ?' : ''} ORDER BY a.created_at DESC LIMIT 200`, ...(t ? [t] : []));
  });
}

export { ROLES, generatePin };
