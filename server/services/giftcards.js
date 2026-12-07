import { one, all, run, tx, now, json } from '../db.js';
import { encrypt, decrypt, hmac, normalizeCode, formatCode, generateCode, generatePin, newId, randomToken } from '../crypto.js';
import { EpayClient } from '../providers/epay.js';

export class AppError extends Error {
  constructor(status, message, code) { super(message); this.status = status; this.code = code || 'ERROR'; }
}

const addMonths = (iso, m) => { const d = new Date(iso); d.setUTCMonth(d.getUTCMonth() + m); return d.toISOString(); };

export function tenantById(id) {
  const t = one('SELECT * FROM tenants WHERE id = ?', id);
  return t && hydrateTenant(t);
}
export function tenantBySlugOrDomain(key) {
  const t = one('SELECT * FROM tenants WHERE slug = ?', key)
    || all('SELECT * FROM tenants').find((x) => json(x.domains, []).includes(key));
  return t && hydrateTenant(t);
}
export function hydrateTenant(t) {
  return { ...t, theme: json(t.theme, {}), settings: json(t.settings, {}), domains: json(t.domains, []) };
}
export function hydrateProduct(p) {
  return p && { ...p, design: json(p.design, {}), denominations: json(p.denominations, []), allow_custom: !!p.allow_custom, active: !!p.active };
}

export function epayClientFor(tenantId) {
  const row = one(`SELECT * FROM provider_configs WHERE tenant_id = ? AND provider = 'epay'`, tenantId);
  return new EpayClient({ tenantId, config: json(row?.config, {}) });
}

/* ---------------------------------------------------------------- code sourcing */

/**
 * Get a code for a new card from the product's configured source.
 * internal: generated here | pool: uploaded codes | epay: bought from ePay at issue time.
 */
export async function obtainCode(product, amount, reference) {
  if (product.code_source === 'epay') {
    const client = epayClientFor(product.tenant_id);
    const r = await client.purchaseCode({ ean: product.epay_product_id, amount, reference });
    return { code: r.code, pin: r.pin, source: 'epay', external_ref: r.transactionId };
  }
  if (product.code_source === 'pool') return { source: 'pool' }; // claimed inside the issuing transaction
  return { code: generateCode(16), pin: generatePin(), source: 'internal' };
}

function claimPoolCode(product) {
  const row = one(`SELECT * FROM code_pool WHERE product_id = ? AND status = 'available' ORDER BY created_at LIMIT 1`, product.id);
  if (!row) throw new AppError(409, `No codes left in the pool for "${product.name}". Upload more codes.`, 'POOL_EMPTY');
  run(`UPDATE code_pool SET status = 'assigned' WHERE id = ?`, row.id);
  return { row, code: decrypt(row.code_enc), pin: row.pin_enc ? decrypt(row.pin_enc) : null };
}

/* ---------------------------------------------------------------- ledger */

function ledger(card, type, amount, { channel, reference, idempotencyKey, actor, reversesId, at } = {}) {
  const id = newId('tx');
  run(`INSERT INTO transactions (id, tenant_id, card_id, type, amount, balance_after, channel, reference, idempotency_key, reverses_id, actor, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    id, card.tenant_id, card.id, type, amount, card.balance, channel || 'admin', reference || null,
    idempotencyKey || null, reversesId || null, actor || null, at || now());
  return one('SELECT * FROM transactions WHERE id = ?', id);
}

/** Create a card with value. Must be called with an obtained code (see obtainCode). */
export function issueCard({ tenant, product, amount, sourced, orderId = null, recipient = {}, channel = 'web', actor = 'system', at, source }) {
  if (!Number.isInteger(amount) || amount <= 0) throw new AppError(400, 'Amount must be a positive number of cents');
  return tx(() => {
    let { code, pin } = sourced;
    let poolRow = null;
    if (sourced.source === 'pool') ({ row: poolRow, code, pin } = claimPoolCode(product));
    const norm = normalizeCode(code);
    const issuedAt = at || now();
    const card = {
      id: newId('crd'), tenant_id: tenant.id, product_id: product?.id || null, order_id: orderId,
      code_enc: encrypt(norm), code_hmac: hmac(norm), code_last4: norm.slice(-4), pin_enc: pin ? encrypt(pin) : null,
      initial_value: amount, balance: amount, currency: tenant.settings.currency || 'EUR', status: 'active',
      source: source || sourced.source, external_ref: sourced.external_ref || null,
      recipient_name: recipient.name || null, recipient_email: recipient.email || null,
      sender_name: recipient.from || null, message: recipient.message || null, delivery_date: recipient.deliveryDate || null,
      issued_at: issuedAt,
      expires_at: addMonths(issuedAt, product?.validity_months || tenant.settings.validityMonths || 24),
    };
    try {
      run(`INSERT INTO cards (id, tenant_id, product_id, order_id, code_enc, code_hmac, code_last4, pin_enc, initial_value, balance, currency, status, source,
           external_ref, recipient_name, recipient_email, sender_name, message, delivery_date, issued_at, expires_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        card.id, card.tenant_id, card.product_id, card.order_id, card.code_enc, card.code_hmac, card.code_last4, card.pin_enc,
        card.initial_value, card.balance, card.currency, card.status, card.source, card.external_ref, card.recipient_name,
        card.recipient_email, card.sender_name, card.message, card.delivery_date, card.issued_at, card.expires_at);
    } catch (e) {
      if (String(e.message).includes('UNIQUE')) throw new AppError(409, 'Code collision — code already exists', 'DUPLICATE_CODE');
      throw e;
    }
    if (poolRow) run(`UPDATE code_pool SET assigned_card_id = ? WHERE id = ?`, card.id, poolRow.id);
    ledger(card, 'issue', amount, { channel, actor, reference: orderId, at: issuedAt });
    return { card, code: norm, pin };
  });
}

export function findCardByCode(tenantId, code) {
  const norm = normalizeCode(code);
  if (norm.length < 6) return null;
  return one('SELECT * FROM cards WHERE tenant_id = ? AND code_hmac = ?', tenantId, hmac(norm));
}

function refreshExpiry(card) {
  if (card.status === 'active' && card.expires_at < now()) {
    tx(() => {
      run(`UPDATE cards SET status = 'expired' WHERE id = ?`, card.id);
      card.status = 'expired';
    });
  }
  return card;
}

/** Verify code (+PIN when the card has one). Locks the card after 5 wrong PINs. */
export function authenticateCard(tenantId, code, pin, { requirePin = true } = {}) {
  const card = findCardByCode(tenantId, code);
  if (!card) throw new AppError(404, 'We could not find a gift card with this code. Check the code and try again.', 'NOT_FOUND');
  if (requirePin && card.pin_enc) {
    if (card.failed_pin_attempts >= 5) throw new AppError(423, 'This card is locked after too many wrong PIN attempts. Contact customer service.', 'LOCKED');
    if (!pin || decrypt(card.pin_enc) !== String(pin).trim()) {
      run('UPDATE cards SET failed_pin_attempts = failed_pin_attempts + 1 WHERE id = ?', card.id);
      throw new AppError(401, 'The PIN does not match this card.', 'BAD_PIN');
    }
    if (card.failed_pin_attempts) run('UPDATE cards SET failed_pin_attempts = 0 WHERE id = ?', card.id);
  }
  return refreshExpiry(card);
}

function assertSpendable(card) {
  if (card.status === 'blocked') throw new AppError(403, 'This card is blocked.', 'BLOCKED');
  if (card.status === 'expired') throw new AppError(410, 'This card has expired.', 'EXPIRED');
  if (card.status !== 'active') throw new AppError(403, `Card is ${card.status}.`, 'INACTIVE');
}

/**
 * Spend value. allowPartial: take what's available when amount > balance (typical at checkout).
 * Idempotent: replaying the same idempotencyKey returns the original transaction.
 */
export function redeem({ card, amount, channel, reference, idempotencyKey, actor, allowPartial = false }) {
  if (!Number.isInteger(amount) || amount <= 0) throw new AppError(400, 'Amount must be a positive number of cents');
  return tx(() => {
    if (idempotencyKey) {
      const prev = one('SELECT * FROM transactions WHERE tenant_id = ? AND idempotency_key = ?', card.tenant_id, idempotencyKey);
      if (prev) return { transaction: prev, card: one('SELECT * FROM cards WHERE id = ?', prev.card_id), replayed: true, remainingToPay: Math.max(0, amount + prev.amount) };
    }
    const fresh = one('SELECT * FROM cards WHERE id = ?', card.id);
    assertSpendable(refreshExpiry(fresh));
    if (fresh.balance <= 0) throw new AppError(402, 'This card has no balance left.', 'EMPTY');
    let take = amount;
    if (amount > fresh.balance) {
      if (!allowPartial) throw new AppError(402, `Insufficient balance. Available: ${(fresh.balance / 100).toFixed(2)}`, 'INSUFFICIENT');
      take = fresh.balance;
    }
    run('UPDATE cards SET balance = balance - ? WHERE id = ? AND balance >= ?', take, fresh.id, take);
    fresh.balance -= take;
    const t = ledger(fresh, 'redeem', -take, { channel, reference, idempotencyKey, actor });
    return { transaction: t, card: fresh, remainingToPay: amount - take };
  });
}

/** Undo a redemption (e.g. a cancelled order or a POS void). */
export function reverse({ tenantId, transactionId, actor, channel = 'api', reason }) {
  return tx(() => {
    const t = one('SELECT * FROM transactions WHERE id = ? AND tenant_id = ?', transactionId, tenantId);
    if (!t) throw new AppError(404, 'Transaction not found');
    if (t.type !== 'redeem') throw new AppError(400, 'Only redemptions can be reversed');
    if (one('SELECT id FROM transactions WHERE reverses_id = ?', t.id)) throw new AppError(409, 'Already reversed');
    const card = one('SELECT * FROM cards WHERE id = ?', t.card_id);
    run('UPDATE cards SET balance = balance + ? WHERE id = ?', -t.amount, card.id);
    card.balance += -t.amount;
    return { transaction: ledger(card, 'reversal', -t.amount, { channel, actor, reversesId: t.id, reference: reason }), card };
  });
}

export function addValue({ card, amount, actor, channel = 'admin', reference, type = 'topup' }) {
  if (!Number.isInteger(amount) || amount === 0) throw new AppError(400, 'Amount must be a non-zero number of cents');
  return tx(() => {
    const fresh = one('SELECT * FROM cards WHERE id = ?', card.id);
    if (['void'].includes(fresh.status)) throw new AppError(400, 'Card is void');
    if (fresh.balance + amount < 0) throw new AppError(400, 'Balance cannot go below zero');
    run('UPDATE cards SET balance = balance + ? WHERE id = ?', amount, fresh.id);
    fresh.balance += amount;
    return { transaction: ledger(fresh, type, amount, { channel, actor, reference }), card: fresh };
  });
}

export function setCardStatus({ card, status, actor }) {
  if (!['active', 'blocked', 'void'].includes(status)) throw new AppError(400, 'Invalid status');
  return tx(() => {
    run('UPDATE cards SET status = ?, failed_pin_attempts = 0 WHERE id = ?', status, card.id);
    const fresh = one('SELECT * FROM cards WHERE id = ?', card.id);
    if (status === 'void' && fresh.balance > 0) {
      const amt = fresh.balance;
      run('UPDATE cards SET balance = 0 WHERE id = ?', fresh.id); fresh.balance = 0;
      ledger(fresh, 'void', -amt, { channel: 'admin', actor });
    }
    return fresh;
  });
}

/** Public, consumer-safe view of a card. */
export function cardView(card, { withCode = false } = {}) {
  const p = card.product_id ? hydrateProduct(one('SELECT * FROM products WHERE id = ?', card.product_id)) : null;
  return {
    id: card.id,
    code: withCode ? formatCode(decrypt(card.code_enc)) : `••••-••••-••••-${card.code_last4}`,
    pin: withCode && card.pin_enc ? decrypt(card.pin_enc) : undefined,
    hasPin: !!card.pin_enc,
    last4: card.code_last4,
    balance: card.balance, initialValue: card.initial_value, currency: card.currency,
    status: card.status, issuedAt: card.issued_at, expiresAt: card.expires_at,
    recipientName: card.recipient_name, senderName: card.sender_name, message: card.message,
    product: p && { id: p.id, name: p.name, design: p.design, image: p.image_data },
  };
}

export function cardTransactions(cardId) {
  return all('SELECT id, type, amount, balance_after, channel, reference, actor, reverses_id, created_at FROM transactions WHERE card_id = ? ORDER BY created_at DESC', cardId);
}

/* ---------------------------------------------------------------- orders */

export function orderNumber(tenant) {
  const n = one('SELECT COUNT(*) c FROM orders WHERE tenant_id = ?', tenant.id).c + 100001;
  return `${(tenant.slug.slice(0, 3)).toUpperCase()}-${n}`;
}

export function createOrder({ tenant, items, buyer, channel }) {
  if (!Array.isArray(items) || !items.length) throw new AppError(400, 'Your bag is empty');
  if (!buyer?.email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(buyer.email)) throw new AppError(400, 'Please enter a valid email address');
  const lines = items.map((it) => {
    const p = hydrateProduct(one('SELECT * FROM products WHERE id = ? AND tenant_id = ? AND active = 1', it.productId, tenant.id));
    if (!p) throw new AppError(400, 'A card in your bag is no longer available');
    const amount = Math.round(Number(it.amount));
    const okDenom = p.denominations.includes(amount);
    if (!okDenom && !(p.allow_custom && amount >= p.min_amount && amount <= p.max_amount))
      throw new AppError(400, `Choose an amount between €${p.min_amount / 100} and €${p.max_amount / 100} for ${p.name}`);
    const qty = Math.max(1, Math.min(20, parseInt(it.qty || 1, 10)));
    if (p.code_source === 'pool' && one(`SELECT COUNT(*) n FROM code_pool WHERE product_id = ? AND status = 'available'`, p.id).n < qty)
      throw new AppError(409, `${p.name} is temporarily sold out. Please choose another design.`, 'SOLD_OUT');
    const r = it.recipient || {};
    if (r.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(r.email)) throw new AppError(400, 'Recipient email address looks invalid');
    return {
      productId: p.id, productName: p.name, amount, qty,
      recipient: { name: str(r.name, 80), email: str(r.email, 160), from: str(r.from, 80), message: str(r.message, 300), deliveryDate: r.deliveryDate || null },
    };
  });
  const total = lines.reduce((s, l) => s + l.amount * l.qty, 0);
  const maxOrder = tenant.settings.maxOrderValue || 250000;
  if (total > maxOrder) throw new AppError(400, `Orders above €${maxOrder / 100} are handled by our business team.`);
  const order = {
    id: newId('ord'), tenant_id: tenant.id, number: orderNumber(tenant), access_token: randomToken(18),
    buyer_email: buyer.email.trim().toLowerCase(), buyer_name: str(buyer.name, 120), items: JSON.stringify(lines), total,
    status: 'pending', channel: channel === 'mobile' ? 'mobile' : 'web', created_at: now(),
  };
  run(`INSERT INTO orders (id, tenant_id, number, access_token, buyer_email, buyer_name, items, total, status, channel, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`, order.id, order.tenant_id, order.number, order.access_token, order.buyer_email,
  order.buyer_name, order.items, order.total, order.status, order.channel, order.created_at);
  return order;
}
const str = (s, n) => (s == null ? null : String(s).trim().slice(0, n) || null);

/** Called once payment is confirmed: issue a card for every unit and queue delivery emails. */
export async function fulfillOrder(orderId) {
  const order = one('SELECT * FROM orders WHERE id = ?', orderId);
  if (!order || order.status !== 'paid') return;
  if (one('SELECT id FROM cards WHERE order_id = ? LIMIT 1', orderId)) return; // already fulfilled
  const tenant = tenantById(order.tenant_id);
  for (const line of json(order.items, [])) {
    const product = hydrateProduct(one('SELECT * FROM products WHERE id = ?', line.productId));
    for (let i = 0; i < line.qty; i++) {
      const sourced = await obtainCode(product, line.amount, `${order.number}-${line.productId}-${i}`);
      const { card } = issueCard({ tenant, product, amount: line.amount, sourced, orderId, recipient: line.recipient, channel: order.channel, actor: 'checkout' });
      const to = line.recipient.email || order.buyer_email;
      run(`INSERT INTO outbox (id, tenant_id, card_id, to_email, subject, body, send_at, created_at) VALUES (?,?,?,?,?,?,?,?)`,
        newId('mail'), tenant.id, card.id, to,
        `${line.recipient.from || order.buyer_name || 'Someone'} sent you a ${tenant.name} gift card`,
        `A ${tenant.name} gift card worth €${(line.amount / 100).toFixed(2)}. ${line.recipient.message || ''}`,
        line.recipient.deliveryDate || now(), now());
    }
  }
}

export function audit(req, action, target, details) {
  run(`INSERT INTO audit_log (id, tenant_id, user_id, user_email, action, target, details, ip, created_at) VALUES (?,?,?,?,?,?,?,?,?)`,
    newId('aud'), req.tenantId || null, req.user?.id || null, req.user?.email || req.apiKey?.name || null, action, target || null,
    details ? JSON.stringify(details) : null, req.ip || null, now());
}
