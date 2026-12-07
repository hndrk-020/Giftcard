import { one, all, now, dataVersion } from '../db.js';
import { config } from '../config.js';

/**
 * Dashboard figures for one tenant (tenantId) or the whole platform (tenantId = null).
 * from/to are ISO dates (inclusive). Returns KPIs for the period, the previous equal-length
 * period for deltas, daily series and breakdowns.
 */
// Cache results until the next write: dashboard queries aggregate whole tables. In the public demo the
// all-brands overview may also be up to 30 minutes old, so visitors' test orders don't recompute it each time.
const cache = new Map();
export function dashboard(args) {
  const key = JSON.stringify([args.tenantId || null, args.from || null, args.to || null, new Date().toISOString().slice(0, 13)]);
  const hit = cache.get(key);
  const fresh = hit && (hit.version === dataVersion || (config.demo && !args.tenantId && Date.now() - hit.at < 30 * 60e3));
  if (fresh) return hit.value;
  if (cache.size > 100) cache.clear();
  const value = computeDashboard(args);
  cache.set(key, { version: dataVersion, at: Date.now(), value });
  return value;
}

function computeDashboard({ tenantId, from, to }) {
  const end = to ? new Date(to + 'T23:59:59.999Z') : new Date();
  const start = from ? new Date(from + 'T00:00:00Z') : new Date(end.getTime() - 29 * 864e5);
  const span = end.getTime() - start.getTime();
  const prevStart = new Date(start.getTime() - span - 1), prevEnd = new Date(start.getTime() - 1);
  const T = tenantId ? 'AND tenant_id = ?' : '';
  const tp = tenantId ? [tenantId] : [];
  const S = start.toISOString(), E = end.toISOString();

  const kpis = (s, e) => {
    const o = one(`SELECT COUNT(*) orders, COALESCE(SUM(total),0) revenue FROM orders WHERE status='paid' AND paid_at BETWEEN ? AND ? ${T}`, s, e, ...tp);
    const c = one(`SELECT COUNT(*) cards, COALESCE(SUM(initial_value),0) issued FROM cards WHERE issued_at BETWEEN ? AND ? ${T}`, s, e, ...tp);
    const r = one(`SELECT COALESCE(-SUM(amount),0) redeemed, COUNT(*) redemptions FROM transactions WHERE type='redeem' AND created_at BETWEEN ? AND ? ${T}`, s, e, ...tp);
    const rv = one(`SELECT COALESCE(SUM(amount),0) v FROM transactions WHERE type='reversal' AND created_at BETWEEN ? AND ? ${T}`, s, e, ...tp);
    return { revenue: o.revenue, orders: o.orders, aov: o.orders ? Math.round(o.revenue / o.orders) : 0,
      cardsIssued: c.cards, valueIssued: c.issued, redeemed: r.redeemed - rv.v, redemptions: r.redemptions };
  };
  const cur = kpis(S, E), prev = kpis(prevStart.toISOString(), prevEnd.toISOString());

  const liability = one(`SELECT COALESCE(SUM(balance),0) v, COUNT(*) n FROM cards WHERE status='active' ${T}`, ...tp);
  const expired = one(`SELECT COALESCE(SUM(balance),0) v FROM cards WHERE status='expired' ${T}`, ...tp);
  const lifetime = one(`SELECT COALESCE(SUM(initial_value),0) issued FROM cards WHERE 1=1 ${T}`, ...tp);
  const lifeRedeemed = one(`SELECT COALESCE(-SUM(amount),0) v FROM transactions WHERE type IN ('redeem','reversal') ${T}`, ...tp);
  const topups = one(`SELECT COALESCE(SUM(amount),0) v FROM transactions WHERE type='topup' ${T}`, ...tp);

  // Daily series
  const days = [];
  for (let d = new Date(S.slice(0, 10)); d <= end; d = new Date(d.getTime() + 864e5)) days.push(d.toISOString().slice(0, 10));
  const salesByDay = Object.fromEntries(all(`SELECT substr(paid_at,1,10) d, SUM(total) v, COUNT(*) n FROM orders WHERE status='paid' AND paid_at BETWEEN ? AND ? ${T} GROUP BY d`, S, E, ...tp).map((r) => [r.d, r]));
  const redByDay = Object.fromEntries(all(`SELECT substr(created_at,1,10) d, -SUM(amount) v FROM transactions WHERE type='redeem' AND created_at BETWEEN ? AND ? ${T} GROUP BY d`, S, E, ...tp).map((r) => [r.d, r.v]));
  const series = days.map((d) => ({ date: d, sales: salesByDay[d]?.v || 0, orders: salesByDay[d]?.n || 0, redeemed: redByDay[d] || 0 }));

  const byProduct = all(`SELECT p.name, p.id, COUNT(c.id) cards, COALESCE(SUM(c.initial_value),0) value
    FROM cards c JOIN products p ON p.id = c.product_id WHERE c.issued_at BETWEEN ? AND ? ${tenantId ? 'AND c.tenant_id = ?' : ''}
    GROUP BY p.id ORDER BY value DESC LIMIT 8`, S, E, ...tp);
  const byChannel = all(`SELECT channel, COUNT(*) orders, SUM(total) value FROM orders WHERE status='paid' AND paid_at BETWEEN ? AND ? ${T} GROUP BY channel ORDER BY value DESC`, S, E, ...tp);
  const byDenomination = all(`SELECT initial_value amount, COUNT(*) n FROM cards WHERE issued_at BETWEEN ? AND ? ${T} GROUP BY initial_value ORDER BY n DESC LIMIT 7`, S, E, ...tp);
  const redeemChannels = all(`SELECT channel, -SUM(amount) value, COUNT(*) n FROM transactions WHERE type='redeem' AND created_at BETWEEN ? AND ? ${T} GROUP BY channel ORDER BY value DESC`, S, E, ...tp);
  const byMethod = all(`SELECT payment_method method, COUNT(*) n, SUM(total) value FROM orders WHERE status='paid' AND paid_at BETWEEN ? AND ? ${T} GROUP BY payment_method ORDER BY value DESC`, S, E, ...tp);

  const recentOrders = all(`SELECT o.id, o.number, o.buyer_email, o.total, o.status, o.channel, o.payment_method, o.created_at, t.name tenant
    FROM orders o JOIN tenants t ON t.id = o.tenant_id WHERE 1=1 ${tenantId ? 'AND o.tenant_id = ?' : ''} ORDER BY o.created_at DESC LIMIT 8`, ...tp);

  const stock = all(`SELECT p.id, p.name, p.low_stock_threshold threshold, t.name tenant,
      (SELECT COUNT(*) FROM code_pool cp WHERE cp.product_id = p.id AND cp.status='available') available
    FROM products p JOIN tenants t ON t.id = p.tenant_id WHERE p.code_source = 'pool' ${tenantId ? 'AND p.tenant_id = ?' : ''}`, ...tp);
  const expiringSoon = one(`SELECT COUNT(*) n, COALESCE(SUM(balance),0) v FROM cards WHERE status='active' AND balance > 0 AND expires_at BETWEEN ? AND ? ${T}`,
    now(), new Date(Date.now() + 60 * 864e5).toISOString(), ...tp);
  const alerts = [];
  for (const s of stock) if (s.available < s.threshold) alerts.push({ level: s.available === 0 ? 'critical' : 'warning', text: `${s.name}${tenantId ? '' : ` (${s.tenant})`}: ${s.available} codes left in pool` });
  if (expiringSoon.n) alerts.push({ level: 'info', text: `${expiringSoon.n} cards with €${Math.round(expiringSoon.v / 100).toLocaleString('nl-NL')} balance expire within 60 days` });
  const lockedCards = one(`SELECT COUNT(*) n FROM cards WHERE failed_pin_attempts >= 5 ${T}`, ...tp).n;
  if (lockedCards) alerts.push({ level: 'warning', text: `${lockedCards} cards locked after wrong PIN attempts` });

  const tenants = tenantId ? null : all(`SELECT t.id, t.name, t.slug,
      (SELECT COALESCE(SUM(total),0) FROM orders o WHERE o.tenant_id = t.id AND o.status='paid' AND o.paid_at BETWEEN ? AND ?) revenue,
      (SELECT COUNT(*) FROM cards c WHERE c.tenant_id = t.id AND c.issued_at BETWEEN ? AND ?) cards,
      (SELECT COALESCE(SUM(balance),0) FROM cards c WHERE c.tenant_id = t.id AND c.status='active') liability
    FROM tenants t ORDER BY revenue DESC`, S, E, S, E);

  return {
    range: { from: S.slice(0, 10), to: E.slice(0, 10) },
    kpis: cur, previous: prev,
    liability: liability.v, activeCards: liability.n,
    redemptionRate: lifetime.issued ? lifeRedeemed.v / (lifetime.issued + topups.v) : 0,
    breakage: expired.v,
    series, byProduct, byChannel, byDenomination, redeemChannels, byMethod, recentOrders, alerts, stock, tenants,
  };
}
