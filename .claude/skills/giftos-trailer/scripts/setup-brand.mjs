// Make a local GiftOS store for a brand, styled from its website, so capture.cjs can record it.
// Needs a local GiftOS seeded with the pitch profile (platform admin admin@giftos.dev) and started with BRAND_SCAN_ALLOW_PRIVATE=0.
// BASE=http://localhost:3100 node setup-brand.mjs --name "Macy's" --slug macys --url https://www.macys.com [--currency USD] [--primary #e21a2c]
// Prints JSON: { slug, email, password, theme colors, fonts } for the trailer spec.
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const B = (process.env.BASE || 'http://localhost:3000').replace(/\/$/, '');
const name = arg('name'), slug = arg('slug'), url = arg('url'), currency = arg('currency', 'EUR');
if (!name || !slug) { console.error('--name and --slug are required'); process.exit(1); }
let token;
const j = async (path, opt = {}) => { const r = await fetch(B + path, { ...opt, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) } }); const b = await r.json().catch(() => ({})); if (!r.ok) throw new Error(`${path}: ${r.status} ${b.error || JSON.stringify(b).slice(0, 200)}`); return b; };
token = (await j('/api/admin/login', { method: 'POST', body: JSON.stringify({ email: process.env.ADMIN_EMAIL || 'admin@giftos.dev', password: process.env.ADMIN_PASSWORD || 'demo-admin-2026' }) })).token;
let scan = null;
if (url) { try { scan = await j('/api/admin/brand-scan', { method: 'POST', body: JSON.stringify({ url }) }); } catch (e) { console.error('website import failed, using --primary:', e.message); } }
const primary = arg('primary') || scan?.colors?.primary || '#1d1d1b';
const colors = { bg: '#fbfaf8', surface: '#ffffff', text: '#1d1d1b', muted: '#6f6a66', primary, primaryText: '#ffffff', accent: primary, border: '#e7e3df', soft: '#f3f0ec', ...(scan?.colors || {}) };
if (arg('primary')) colors.primary = colors.accent = primary;
const theme = { wordmark: name, tagline: 'Gift cards', colors, fonts: scan?.fonts ? { head: scan.fonts.head, body: scan.fonts.body } : undefined, fontImport: scan?.fonts?.googleFonts || [], radius: scan?.radius ?? 12, buttonCase: scan?.buttonCase || 'none', logo: scan?.logo || undefined, sourceUrl: url,
  hero: { eyebrow: 'Gift cards', title: `Give the gift of ${name}`, subtitle: 'Choose a design, add a personal message and send it in seconds.' },
  usp: ['Delivered instantly by email', 'Spend in store and online', 'Check your balance anytime'] };
const email = `trailer@${slug}.example`, password = 'trailer-' + slug + '-2026';
let ten = (await j('/api/admin/tenants')).find((t) => t.slug === slug);
if (!ten) ten = await j('/api/admin/tenants', { method: 'POST', body: JSON.stringify({ name, slug, theme, settings: { currency, locale: 'en' }, adminEmail: email, adminPassword: password }) });
else ten = await j(`/api/admin/tenants/${ten.id}`, { method: 'PATCH', body: JSON.stringify({ name, theme }) });
const bold = scan?.card?.bold || { colors: [primary, primary], accent: '#ffffff', ink: '#ffffff' };
const light = scan?.card?.light || { colors: ['#f6f2ee', '#e9e1d8'], accent: primary, ink: '#1d1d1b' };
const designs = [['Classic', 'minimal', bold], ['Happy Birthday', 'confetti', light], ['Thank You', 'leaves', light], ['Celebrate', 'bloom', bold], ['With Love', 'waves', light], ['Premium', 'gold', { colors: ['#1d1d1b', '#3b342b'], accent: '#c9a96e', ink: '#f3e6cf' }]];
const existing = await j('/api/admin/products?tenant=' + ten.id).catch(() => []);
const denoms = currency === 'USD' ? [2500, 5000, 10000, 15000] : [1500, 2500, 5000, 10000];
for (const [i, [pname, template, d]] of designs.entries()) {
  if (existing.some((p) => p.name === pname && p.tenant_id === ten.id)) continue;
  await j('/api/admin/products?tenant=' + ten.id, { method: 'POST', body: JSON.stringify({ tenantId: ten.id, name: pname, category: 'Gift cards', description: `${name} gift card`, design: { template, ...d, label: pname }, denominations: denoms, min_amount: denoms[0], max_amount: denoms.at(-1), sort: i }) });
}
console.log(JSON.stringify({ slug, email, password, primary: colors.primary, colors, displayFont: scan?.fonts?.headName || null, bodyFont: scan?.fonts?.bodyName || null, fontCss: scan?.fonts?.googleFonts?.[0] || null, logo: !!scan?.logo, heroImage: scan?.heroImage || null }, null, 1));
