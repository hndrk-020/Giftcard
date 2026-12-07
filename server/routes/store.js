// Public storefront API — used by the consumer web/mobile store of every tenant.
import { one, all, run, now, json } from '../db.js';
import { hmac, safeEqual } from '../crypto.js';
import { rateLimit, cents, required } from '../http.js';
import { PAYMENT_METHODS, paymentProvider } from '../providers/payments.js';
import { config } from '../config.js';
import {
  AppError, tenantBySlugOrDomain, hydrateProduct, createOrder, fulfillOrder, authenticateCard, cardView,
  cardTransactions, redeem,
} from '../services/giftcards.js';

const walletToken = (card) => `${card.id}.${hmac('wallet:' + card.id).slice(0, 32)}`;
function cardFromWalletToken(tenantId, token) {
  const [id, sig] = String(token).split('.');
  if (!id || !sig || !safeEqual(sig, hmac('wallet:' + id).slice(0, 32))) return null;
  return one('SELECT * FROM cards WHERE id = ? AND tenant_id = ?', id, tenantId);
}

function tenantOr404(slug) {
  const t = tenantBySlugOrDomain(slug);
  if (!t || t.status !== 'active') throw new AppError(404, 'Store not found');
  return t;
}

export function publicTenant(t) {
  return { id: t.id, slug: t.slug, name: t.name, theme: t.theme,
    settings: { currency: t.settings.currency || 'EUR', validityMonths: t.settings.validityMonths || 24, supportEmail: t.settings.supportEmail, locale: t.settings.locale || 'en' } };
}

export function storeRoutes(r) {
  r.get('/api/store/:slug', ({ params }) => {
    const t = tenantOr404(params.slug);
    const products = all('SELECT * FROM products WHERE tenant_id = ? AND active = 1 ORDER BY sort, created_at', t.id).map(hydrateProduct)
      .map((p) => ({ id: p.id, name: p.name, description: p.description, category: p.category, design: p.design, image: p.image_data,
        denominations: p.denominations, soldOut: p.code_source === 'pool' && !one(`SELECT 1 FROM code_pool WHERE product_id = ? AND status = 'available'`, p.id), allowCustom: p.allow_custom, min: p.min_amount, max: p.max_amount, validityMonths: p.validity_months }));
    return { tenant: publicTenant(t), products, paymentMethods: PAYMENT_METHODS, demo: config.demo };
  });

  r.post('/api/store/:slug/orders', async (req) => {
    const t = tenantOr404(req.params.slug);
    rateLimit(`order:${req.ip}`, 20, 60_000);
    const { items, buyer, paymentMethod, issuer, channel } = req.body || {};
    if (!PAYMENT_METHODS.some((m) => m.id === paymentMethod)) throw new AppError(400, 'Choose a payment method');
    const order = createOrder({ tenant: t, items, buyer, channel });
    const psp = paymentProvider();
    const pay = await psp.createPayment({ order, method: paymentMethod, issuer, returnUrl: `/s/${t.slug}#/order/${order.id}?t=${order.access_token}` });
    run('UPDATE orders SET payment_provider = ?, payment_method = ?, payment_ref = ? WHERE id = ?', psp.name, paymentMethod, pay.ref, order.id);
    return { orderId: order.id, number: order.number, token: order.access_token, checkoutUrl: pay.checkoutUrl };
  });

  r.get('/api/store/:slug/orders/:id', ({ params, query }) => {
    const t = tenantOr404(params.slug);
    const o = one('SELECT * FROM orders WHERE id = ? AND tenant_id = ?', params.id, t.id);
    if (!o || !safeEqual(o.access_token, query.t || '')) throw new AppError(404, 'Order not found');
    const cards = all('SELECT * FROM cards WHERE order_id = ? ORDER BY issued_at', o.id)
      .map((c) => ({ ...cardView(c, { withCode: true }), walletToken: walletToken(c) }));
    return { order: { id: o.id, number: o.number, status: o.status, total: o.total, buyerEmail: o.buyer_email, items: json(o.items, []), createdAt: o.created_at, paymentMethod: o.payment_method }, cards };
  });

  r.post('/api/store/:slug/balance', (req) => {
    const t = tenantOr404(req.params.slug);
    rateLimit(`bal:${req.ip}`, 10, 60_000);
    required(req.body, 'code');
    const card = authenticateCard(t.id, req.body.code, req.body.pin);
    return { card: { ...cardView(card, { withCode: true }), walletToken: walletToken(card) }, transactions: cardTransactions(card.id).slice(0, 20) };
  });

  r.post('/api/store/:slug/wallet', (req) => {
    const t = tenantOr404(req.params.slug);
    rateLimit(`wallet:${req.ip}`, 30, 60_000);
    const tokens = (req.body?.tokens || []).slice(0, 50);
    return { cards: tokens.map((tok) => {
      const c = cardFromWalletToken(t.id, tok);
      return c ? { ...cardView(c, { withCode: true }), walletToken: tok } : { walletToken: tok, missing: true };
    }) };
  });

  // Online redemption demo — what the tenant's webshop checkout would do via the merchant API.
  r.post('/api/store/:slug/redeem', (req) => {
    const t = tenantOr404(req.params.slug);
    rateLimit(`redeem:${req.ip}`, 10, 60_000);
    const { walletToken: tok, code, pin, amount, reference } = req.body || {};
    const card = tok ? cardFromWalletToken(t.id, tok) : authenticateCard(t.id, code, pin);
    if (!card) throw new AppError(404, 'Card not found');
    const res = redeem({ card, amount: cents(amount), channel: 'webshop', reference: reference || 'Online order', allowPartial: true, actor: 'consumer' });
    return { card: cardView(res.card, { withCode: true }), transaction: res.transaction, remainingToPay: res.remainingToPay };
  });

  /* -------- payment flow (mock PSP; replace with provider webhook verification) -------- */
  r.get('/api/payments/mock/:orderId', ({ params }) => {
    const o = one('SELECT o.id, o.number, o.total, o.status, o.payment_method, t.name tenant FROM orders o JOIN tenants t ON t.id = o.tenant_id WHERE o.id = ?', params.orderId);
    if (!o) throw new AppError(404, 'Payment not found');
    return o;
  });
  r.post('/api/payments/mock/complete', async (req) => {
    const { order: id, ref, result } = req.body || {};
    const o = one('SELECT * FROM orders WHERE id = ? AND payment_ref = ?', id, ref);
    if (!o) throw new AppError(404, 'Payment not found');
    if (o.status === 'pending') {
      const status = result === 'paid' ? 'paid' : 'failed';
      run('UPDATE orders SET status = ?, paid_at = ? WHERE id = ?', status, status === 'paid' ? now() : null, o.id);
      if (status === 'paid') {
        try { await fulfillOrder(o.id); }
        catch (e) { console.error('fulfilment failed', o.id, e.message); /* order stays paid; admin can retry from Orders */ }
      }
    }
    return { ok: true };
  });
}
