// Merchant API v1 — for tills (POS), webshop checkouts and partner systems. Auth: X-Api-Key header.
import { one, run, now, json } from '../db.js';
import { sha256, formatCode } from '../crypto.js';
import { rateLimit, cents, required } from '../http.js';
import {
  AppError, tenantById, hydrateProduct, authenticateCard, cardView, redeem, reverse, obtainCode, issueCard, audit,
} from '../services/giftcards.js';

function apiAuth(req, scopeNeeded) {
  const key = req.headers['x-api-key'];
  if (!key) throw new AppError(401, 'Missing X-Api-Key header');
  const k = one('SELECT * FROM api_keys WHERE key_hash = ? AND revoked_at IS NULL', sha256(String(key)));
  if (!k) throw new AppError(401, 'Invalid API key');
  if (!json(k.scopes, []).includes(scopeNeeded)) throw new AppError(403, `API key lacks scope: ${scopeNeeded}`);
  rateLimit(`api:${k.id}`, 600, 60_000);
  run('UPDATE api_keys SET last_used_at = ? WHERE id = ?', now(), k.id);
  req.apiKey = k; req.tenantId = k.tenant_id;
  return tenantById(k.tenant_id);
}

const view = (c) => { const v = cardView(c); return { id: v.id, last4: v.last4, balance: v.balance, currency: v.currency, status: v.status, expiresAt: v.expiresAt }; };

export function merchantRoutes(r) {
  r.post('/api/v1/balance', (req) => {
    const t = apiAuth(req, 'balance');
    required(req.body, 'code');
    // Tills that scan the barcode in-store may skip the PIN (card is physically present) if the key allows it.
    const card = authenticateCard(t.id, req.body.code, req.body.pin, { requirePin: !json(req.apiKey.scopes, []).includes('pinless') });
    return view(card);
  });

  /** Redeem. Send an Idempotency-Key header: retrying with the same key never charges twice. */
  r.post('/api/v1/redemptions', (req) => {
    const t = apiAuth(req, 'redeem');
    required(req.body, 'code', 'amount');
    const card = authenticateCard(t.id, req.body.code, req.body.pin, { requirePin: !json(req.apiKey.scopes, []).includes('pinless') });
    const res = redeem({ card, amount: cents(req.body.amount), channel: req.body.channel === 'pos' ? 'pos' : 'webshop', reference: req.body.reference,
      idempotencyKey: req.headers['idempotency-key'] || req.body.idempotencyKey, actor: `api:${req.apiKey.name}`, allowPartial: !!req.body.allowPartial });
    return { transactionId: res.transaction.id, amount: -res.transaction.amount, remainingToPay: res.remainingToPay || 0, replayed: !!res.replayed, card: view(res.card) };
  });

  r.post('/api/v1/redemptions/:id/reverse', (req) => {
    const t = apiAuth(req, 'refund');
    const res = reverse({ tenantId: t.id, transactionId: req.params.id, actor: `api:${req.apiKey.name}`, reason: req.body?.reason });
    audit(req, 'api.reverse', res.card.id, { transaction: req.params.id });
    return { transactionId: res.transaction.id, card: view(res.card) };
  });

  /** Activate (sell) a card at the till: returns a new code with value. */
  r.post('/api/v1/cards', async (req) => {
    const t = apiAuth(req, 'issue');
    required(req.body, 'productId', 'amount');
    const product = hydrateProduct(one('SELECT * FROM products WHERE id = ? AND tenant_id = ?', req.body.productId, t.id));
    if (!product) throw new AppError(404, 'Product not found');
    const amount = cents(req.body.amount);
    const sourced = await obtainCode(product, amount, req.body.reference || `api-${Date.now()}`);
    const { card, code, pin } = issueCard({ tenant: t, product, amount, sourced, channel: 'pos', actor: `api:${req.apiKey.name}` });
    audit(req, 'api.issue', card.id, { amount });
    return { ...view(card), code: formatCode(code), pin };
  });
}
