// Demo data: three white-label tenants (Rituals as the showcase), users, card designs, a code pool,
// an ePay-backed product and ~4 months of realistic order / redemption history for the dashboard.
import { one, run, tx, now } from '../db.js';
import { hashPassword, newId, randomToken, sha256, generateCode, generatePin, encrypt, hmac } from '../crypto.js';
import { tenantById, hydrateProduct, issueCard } from './giftcards.js';

let seed = 42;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
const weighted = (pairs) => { let x = rnd() * pairs.reduce((s, p) => s + p[1], 0); for (const [v, w] of pairs) if ((x -= w) <= 0) return v; return pairs[0][0]; };

const PITCH_TENANTS = [
  {
    slug: 'rituals', name: 'Rituals', domains: ['giftcards.rituals.localhost'],
    theme: {
      wordmark: 'RITUALS...', tagline: 'Gift cards',
      colors: { bg: '#f7f3ee', surface: '#ffffff', text: '#1d1d1b', muted: '#77706a', primary: '#1d1d1b', primaryText: '#ffffff', accent: '#b08d57', border: '#e6dfd6', soft: '#efe8de' },
      fonts: { head: "'Didot','Bodoni 72','Playfair Display','Libre Baskerville',Georgia,serif", body: "'Helvetica Neue',Helvetica,Arial,sans-serif" },
      radius: 0, buttonCase: 'uppercase',
      announcement: 'Delivered instantly by email · Valid for 24 months · Use in all stores and online',
      hero: { eyebrow: 'The art of gifting', title: 'Give a moment of calm', subtitle: 'Turn everyday routines into meaningful moments. Choose a design, add a personal note and send it in seconds.' },
      usp: ['Instant delivery by email or print at home', 'Spend in 1,000+ stores and online', 'Check your balance anytime'],
    },
    settings: { currency: 'EUR', validityMonths: 24, supportEmail: 'giftcards@rituals.example', maxOrderValue: 250000, locale: 'en' },
    base: 34,
    products: [
      { name: 'Cherry Blossom', category: 'Celebrate', description: 'Soft petals for a joyful new beginning.', design: { template: 'bloom', colors: ['#f7e1e3', '#e8b4bd'], accent: '#c0526a', ink: '#4a2a31', label: 'Cherry Blossom' }, share: 26 },
      { name: 'Calming Lavender', category: 'Relax', description: 'A gift to slow down and unwind.', design: { template: 'leaves', colors: ['#ebe6f3', '#b8acd6'], accent: '#6b5a9e', ink: '#2e2648', label: 'Calming Lavender' }, share: 20 },
      { name: 'Golden Moments', category: 'Luxury', description: 'Our most luxurious gift, wrapped in gold.', design: { template: 'gold', colors: ['#1d1d1b', '#3b342b'], accent: '#c9a96e', ink: '#f3e6cc', label: 'Golden Moments' }, code_source: 'pool', low_stock_threshold: 150, share: 12 },
      { name: 'Ocean Serenity', category: 'Relax', description: 'Fresh as a sea breeze.', design: { template: 'waves', colors: ['#dcefef', '#7db6b8'], accent: '#2f7a7c', ink: '#14393a', label: 'Ocean Serenity' }, code_source: 'epay', epay_product_id: '8719134000001', share: 14 },
      { name: 'Happy Birthday', category: 'Celebrate', description: 'Make their day a little more special.', design: { template: 'confetti', colors: ['#f8f2ea', '#efe2cc'], accent: '#b08d57', ink: '#1d1d1b', label: 'Happy Birthday' }, share: 18 },
      { name: 'Thank You', category: 'Thank you', description: 'Say thank you, beautifully.', design: { template: 'minimal', colors: ['#e5e9dd', '#c4ceb3'], accent: '#5d6e4a', ink: '#273020', label: 'Thank you' }, share: 10 },
    ],
    denominations: [1500, 2500, 5000, 7500, 10000],
    denomWeights: [[1500, 10], [2500, 30], [5000, 34], [7500, 12], [10000, 10], [4000, 4]],
  },
  {
    slug: 'bol', name: 'bol', domains: [],
    theme: {
      wordmark: 'bol', tagline: 'Cadeaukaarten',
      colors: { bg: '#f3f3f8', surface: '#ffffff', text: '#0a0a2d', muted: '#5c5c7a', primary: '#0000a4', primaryText: '#ffffff', accent: '#ffd400', border: '#dcdcea', soft: '#e7e7f3' },
      fonts: { head: "'Helvetica Neue',Arial,sans-serif", body: "'Helvetica Neue',Arial,sans-serif" },
      radius: 12, buttonCase: 'none',
      announcement: 'Direct in je mailbox · Te besteden aan miljoenen artikelen',
      hero: { eyebrow: 'Cadeaukaart', title: 'Altijd het juiste cadeau', subtitle: 'Kies een ontwerp, kies een bedrag en verstuur direct per e-mail.' },
      usp: ['Direct per e-mail', 'Miljoenen artikelen', 'Saldo altijd inzichtelijk'],
    },
    settings: { currency: 'EUR', validityMonths: 24, supportEmail: 'cadeaukaart@bol.example', maxOrderValue: 250000, locale: 'nl' },
    base: 58,
    products: [
      { name: 'Cadeaukaart', category: 'Algemeen', description: 'De klassieker.', design: { template: 'minimal', colors: ['#0000a4', '#1a1ad6'], accent: '#ffd400', ink: '#ffffff', label: 'Cadeaukaart' }, share: 50 },
      { name: 'Gefeliciteerd', category: 'Feest', description: 'Voor elke verjaardag.', design: { template: 'confetti', colors: ['#fff6cc', '#ffe066'], accent: '#0000a4', ink: '#0a0a2d', label: 'Gefeliciteerd!' }, share: 30 },
      { name: 'Sinterklaas', category: 'Feestdagen', description: 'Pakjesavond-proof.', design: { template: 'waves', colors: ['#c8102e', '#8a0b20'], accent: '#ffd400', ink: '#ffffff', label: 'Sinterklaas' }, share: 20 },
    ],
    denominations: [1000, 2000, 2500, 5000, 10000],
    denomWeights: [[1000, 18], [2000, 25], [2500, 25], [5000, 22], [10000, 10]],
  },
  {
    slug: 'vvv', name: 'VVV Cadeaukaart', domains: [],
    theme: {
      wordmark: 'VVV', tagline: 'Cadeaukaart',
      colors: { bg: '#f4f6fa', surface: '#ffffff', text: '#0b2545', muted: '#5a6b82', primary: '#0b2f6b', primaryText: '#ffffff', accent: '#f28c00', border: '#d9e0ea', soft: '#e6ecf4' },
      fonts: { head: "'Trebuchet MS','Segoe UI',Arial,sans-serif", body: "'Segoe UI',Arial,sans-serif" },
      radius: 16, buttonCase: 'none',
      announcement: 'Te besteden bij duizenden winkels, restaurants en uitjes',
      hero: { eyebrow: 'De cadeaukaart van Nederland', title: 'Geef keuze', subtitle: 'Bij duizenden acceptanten in heel Nederland.' },
      usp: ['Duizenden acceptanten', 'Direct per e-mail', 'Saldo checken in 1 klik'],
    },
    settings: { currency: 'EUR', validityMonths: 24, supportEmail: 'service@vvv.example', maxOrderValue: 250000, locale: 'nl' },
    base: 22,
    products: [
      { name: 'VVV Cadeaukaart', category: 'Algemeen', description: 'Overal te besteden.', design: { template: 'waves', colors: ['#0b2f6b', '#1f4f9c'], accent: '#f28c00', ink: '#ffffff', label: 'Cadeaukaart' }, share: 60 },
      { name: 'Dinerkaart', category: 'Uit eten', description: 'Voor een avondje uit.', design: { template: 'leaves', colors: ['#2c3e2f', '#4b6b4f'], accent: '#f2c48d', ink: '#ffffff', label: 'Diner' }, share: 25 },
      { name: 'Bedankt', category: 'Zakelijk', description: 'Voor medewerkers en relaties.', design: { template: 'gold', colors: ['#0b2545', '#13315c'], accent: '#f28c00', ink: '#ffffff', label: 'Bedankt' }, share: 15 },
    ],
    denominations: [1000, 2500, 5000, 7500, 10000],
    denomWeights: [[1000, 12], [2500, 34], [5000, 30], [7500, 12], [10000, 12]],
  },
];

const DAYS = 120;
let today = new Date();
const emails = ['sanne', 'daan', 'emma', 'lucas', 'julia', 'milan', 'lotte', 'sem', 'fleur', 'thijs', 'noor', 'bram', 'anna', 'jesse', 'eva', 'ruben', 'lisa', 'tim'];
const domains = ['gmail.com', 'outlook.com', 'hotmail.nl', 'ziggo.nl', 'kpnmail.nl', 'icloud.com'];

function dayMultiplier(d) {
  const dow = d.getUTCDay();
  let m = dow === 0 || dow === 6 ? 1.3 : 1;
  const md = d.getUTCMonth() * 100 + d.getUTCDate();
  if (md >= 1120 && md <= 1205) m *= 1 + (Math.min(md, 1205) - 1120) / 30; // Sinterklaas run-up
  if (md === 1205) m *= 1.4;
  if (md >= 1206) m *= 1.5; // Christmas season
  return m;
}

export function seedDemo({ profile = 'pitch', scale = 1 } = {}) {
if (one('SELECT COUNT(*) n FROM tenants').n) return null;
seed = 42; today = new Date();
const TENANTS = profile === 'public' ? publicTenants() : PITCH_TENANTS;
const firstSlug = TENANTS[0].slug;
tx(() => {
  run('INSERT INTO users (id, tenant_id, email, name, role, password_hash, created_at) VALUES (?,?,?,?,?,?,?)',
    newId('usr'), null, 'admin@giftos.dev', 'Platform Admin', 'platform_admin', hashPassword('demo-admin-2026'), now());

  for (const T of TENANTS) {
    const tid = newId('ten');
    run('INSERT INTO tenants (id, slug, name, theme, settings, domains, created_at) VALUES (?,?,?,?,?,?,?)',
      tid, T.slug, T.name, JSON.stringify(T.theme), JSON.stringify(T.settings), JSON.stringify(T.domains), new Date(today.getTime() - (DAYS + 400) * 864e5).toISOString());
    run('INSERT INTO users (id, tenant_id, email, name, role, password_hash, created_at) VALUES (?,?,?,?,?,?,?)',
      newId('usr'), tid, `${T.slug}@giftos.dev`, `${T.name} Admin`, 'tenant_admin', hashPassword(`${T.slug}-demo-2026`), now());
    run('INSERT INTO users (id, tenant_id, email, name, role, password_hash, created_at) VALUES (?,?,?,?,?,?,?)',
      newId('usr'), tid, `store@${T.slug}.giftos.dev`, `${T.name} Store Staff`, 'tenant_staff', hashPassword('store-demo-2026'), now());
    run(`INSERT INTO provider_configs (tenant_id, provider, enabled, config) VALUES (?, 'epay', 1, ?)`, tid,
      JSON.stringify({ mode: 'mock', endpoint: 'https://api.provider.example/v1', terminalId: `T${T.slug.toUpperCase().slice(0, 3)}0001`, retailerId: 'R-DEMO', timeoutMs: 8000, maxRetries: 2, mockFailureRate: 0 }));

    const products = T.products.map((P, i) => {
      const id = newId('prd');
      run(`INSERT INTO products (id, tenant_id, name, description, category, design, denominations, allow_custom, min_amount, max_amount, code_source,
           epay_product_id, low_stock_threshold, validity_months, active, sort, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        id, tid, P.name, P.description, P.category, JSON.stringify(P.design), JSON.stringify(T.denominations), 1, 500, 50000,
        P.code_source || 'internal', P.epay_product_id || null, P.low_stock_threshold || 50, 24, 1, i, now());
      return { ...hydrateProduct(one('SELECT * FROM products WHERE id = ?', id)), share: P.share };
    });

    // Pool product: upload a batch of supplier codes
    for (const p of products.filter((x) => x.code_source === 'pool')) {
      const bid = newId('bat');
      const n = 560;
      run('INSERT INTO code_batches (id, tenant_id, product_id, filename, count, created_by, created_at) VALUES (?,?,?,?,?,?,?)',
        bid, tid, p.id, 'golden-moments-batch-01.csv', n, `${T.slug}@giftos.dev`, new Date(today.getTime() - (DAYS + 5) * 864e5).toISOString());
      for (let i = 0; i < n; i++) {
        const c = generateCode(16);
        run('INSERT INTO code_pool (id, tenant_id, product_id, batch_id, code_enc, code_hmac, pin_enc, created_at) VALUES (?,?,?,?,?,?,?,?)',
          newId('pc'), tid, p.id, bid, encrypt(c), hmac(c), encrypt(generatePin()), new Date(today.getTime() - (DAYS + 5) * 864e5).toISOString());
      }
    }

    const tenant = tenantById(tid);
    let orderNo = 100001;
    const productPairs = products.map((p) => [p, p.share]);

    // A cohort of old cards that already expired (breakage)
    for (let i = 0; i < 40; i++) {
      const p = products.find((x) => x.code_source === 'internal');
      const at = new Date(today.getTime() - (760 + i * 3) * 864e5).toISOString();
      const v = pick([2500, 5000]);
      const { card } = issueCard({ tenant, product: p, amount: v, sourced: { code: generateCode(16), pin: generatePin(), source: 'internal' }, channel: 'web', at });
      const spent = Math.round(v * rnd() * 0.7);
      if (spent) { run('UPDATE cards SET balance = balance - ? WHERE id = ?', spent, card.id);
        run(`INSERT INTO transactions (id, tenant_id, card_id, type, amount, balance_after, channel, created_at) VALUES (?,?,?,?,?,?,?,?)`,
          newId('tx'), tid, card.id, 'redeem', -spent, v - spent, 'pos', new Date(Date.parse(at) + 40 * 864e5).toISOString()); }
      run(`UPDATE cards SET status = 'expired' WHERE id = ?`, card.id);
    }

    for (let d = DAYS; d >= 0; d--) {
      const day = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - d));
      const count = Math.round(T.base * scale * dayMultiplier(day) * (0.8 + rnd() * 0.4) * (d === 0 ? (today.getUTCHours() + 1) / 24 : 1));
      for (let k = 0; k < count; k++) {
        const ts = new Date(day.getTime() + (7 + rnd() * 16) * 3600e3);
        if (ts > today) continue;
        const channel = weighted([['mobile', 58], ['web', 34], ['b2b', 8]]);
        const product = weighted(productPairs);
        const amount = weighted(T.denomWeights);
        const qty = channel === 'b2b' ? 5 + Math.floor(rnd() * 20) : rnd() < 0.12 ? 2 : 1;
        const method = channel === 'b2b' ? 'invoice' : weighted([['ideal', 68], ['applepay', 12], ['card', 10], ['paypal', 7], ['bancontact', 3]]);
        const failed = channel !== 'b2b' && rnd() < 0.04;
        const oid = newId('ord');
        const buyer = channel === 'b2b' ? `hr@${pick(['acme', 'brightlabs', 'zuidas-legal', 'noordzee-bv', 'dekker-groep'])}.nl` : `${pick(emails)}.${pick(emails)}${Math.floor(rnd() * 99)}@${pick(domains)}`;
        run(`INSERT INTO orders (id, tenant_id, number, access_token, buyer_email, buyer_name, items, total, status, payment_provider, payment_method, payment_ref, channel, created_at, paid_at)
             VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, oid, tid, `${T.slug.slice(0, 3).toUpperCase()}-${orderNo++}`, randomToken(18), buyer, null,
          JSON.stringify([{ productId: product.id, productName: product.name, amount, qty, recipient: {} }]), amount * qty, failed ? 'failed' : 'paid',
          'globadyme', method, 'gd_seed', channel, ts.toISOString(), failed ? null : new Date(ts.getTime() + 60e3).toISOString());
        if (failed) continue;
        for (let q = 0; q < qty; q++) {
          let sourced;
          if (product.code_source === 'pool') {
            if (!one(`SELECT 1 FROM code_pool WHERE product_id = ? AND status = 'available'`, product.id)) continue;
            sourced = { source: 'pool' };
          } else if (product.code_source === 'epay') sourced = { code: generateCode(16), pin: generatePin(), source: 'epay', external_ref: 'EP' + Math.floor(rnd() * 1e10).toString(36).toUpperCase() };
          else sourced = { code: generateCode(16), pin: generatePin(), source: 'internal' };
          const at = new Date(ts.getTime() + 61e3).toISOString();
          const { card } = issueCard({ tenant, product, amount, sourced, orderId: oid, channel, at, actor: 'checkout' });
          // Redemption behaviour: the older the card, the more likely it has been (partly) spent.
          const ageDays = (today - ts) / 864e5;
          if (rnd() < 1 - Math.exp(-ageDays / 45)) {
            let bal = amount;
            const uses = 1 + Math.floor(rnd() * 3);
            for (let u = 0; u < uses && bal > 0; u++) {
              const spend = u === uses - 1 && rnd() < 0.6 ? bal : Math.min(bal, Math.round(bal * (0.3 + rnd() * 0.6) / 100) * 100);
              if (spend <= 0) break;
              const rt = new Date(ts.getTime() + rnd() * (today - ts));
              bal -= spend;
              run(`INSERT INTO transactions (id, tenant_id, card_id, type, amount, balance_after, channel, reference, created_at) VALUES (?,?,?,?,?,?,?,?,?)`,
                newId('tx'), tid, card.id, 'redeem', -spend, bal, weighted([['pos', 64], ['webshop', 36]]), 'seed', rt.toISOString());
            }
            run('UPDATE cards SET balance = ? WHERE id = ?', bal, card.id);
          }
        }
      }
    }
    // Second supplier batch, uploaded recently (stock ends just below the alert threshold)
    for (const p of products.filter((x) => x.code_source === 'pool')) {
      const bid = newId('bat'), n = 90, at = new Date(today.getTime() - 2 * 864e5).toISOString();
      run('INSERT INTO code_batches (id, tenant_id, product_id, filename, count, created_by, created_at) VALUES (?,?,?,?,?,?,?)', bid, tid, p.id, 'golden-moments-batch-02.csv', n, `${T.slug}@giftos.dev`, at);
      for (let i = 0; i < n; i++) { const c = generateCode(16);
        run('INSERT INTO code_pool (id, tenant_id, product_id, batch_id, code_enc, code_hmac, pin_enc, created_at) VALUES (?,?,?,?,?,?,?,?)', newId('pc'), tid, p.id, bid, encrypt(c), hmac(c), encrypt(generatePin()), at); }
    }
    // A handful of top-ups by customer service
    for (const c of [...Array(12)].map(() => one('SELECT * FROM cards WHERE tenant_id = ? ORDER BY random() LIMIT 1', tid))) {
      run('UPDATE cards SET balance = balance + 1000 WHERE id = ?', c.id);
      run(`INSERT INTO transactions (id, tenant_id, card_id, type, amount, balance_after, channel, reference, actor, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)`,
        newId('tx'), tid, c.id, 'topup', 1000, c.balance + 1000, 'admin', 'Goodwill — delayed delivery', `${T.slug}@giftos.dev`, now());
    }
  }
});

// Demo merchant API key for the showcase tenant
const rit = one('SELECT id FROM tenants WHERE slug = ?', firstSlug);
const key = `gk_live_${randomToken(24)}`;
run('INSERT INTO api_keys (id, tenant_id, name, prefix, key_hash, scopes, created_at) VALUES (?,?,?,?,?,?,?)',
  newId('key'), rit.id, 'Store tills (demo)', key.slice(0, 12), sha256(key), JSON.stringify(['balance', 'redeem', 'refund', 'issue']), now());
return { apiKey: key, tenants: TENANTS.map((t) => t.slug) };
}

/** Fictional brands for the public online demo (no real company's name or branding). */
function publicTenants() {
  const map = {
    rituals: { slug: 'lumea', name: 'Maison Lumea', wordmark: 'LUMEA', supportEmail: 'giftcards@lumea.example' },
    bol: { slug: 'kadokompas', name: 'Kado Kompas', wordmark: 'kadokompas', supportEmail: 'service@kadokompas.example' },
    vvv: { slug: 'stadsbon', name: 'Stadsbon', wordmark: 'STADSBON', supportEmail: 'hallo@stadsbon.example' },
  };
  return PITCH_TENANTS.map((t) => {
    const m = map[t.slug];
    return { ...t, slug: m.slug, name: m.name, domains: [], theme: { ...t.theme, wordmark: m.wordmark }, settings: { ...t.settings, supportEmail: m.supportEmail } };
  });
}

/** Logins created by seedDemo for a given profile. */
export function demoLogins(profile = 'pitch') {
  const slugs = (profile === 'public' ? publicTenants() : PITCH_TENANTS).map((t) => t.slug);
  return { platform: ['admin@giftos.dev', 'demo-admin-2026'], brand: slugs.map((s) => [`${s}@giftos.dev`, `${s}-demo-2026`]), store: [`store@${slugs[0]}.giftos.dev`, 'store-demo-2026'] };
}
