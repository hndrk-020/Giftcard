// Record the GiftOS screens a trailer uses.
// BASE=http://localhost:3100 SLUG=macys EMAIL=... PASSWORD=... node capture.cjs <outDir>
// Optional: PRODUCT=<regex of the card design to buy, default birthday>, MESSAGE=<gift message>.
// EMAIL/PASSWORD default to the first brand login from /api/demo-info (the public demo and pitch copies have it).
// Writes: ph-store, ph-pdp, ph-card (phone), dk-store, dk-dash, dk-designs, dk-term, dk-branding (desktop @2x), card.png (hero card @3x).
const { chromium, devices } = require('playwright');
const fs = require('fs'), path = require('path');
const B = (process.env.BASE || 'http://localhost:3000').replace(/\/$/, ''), ST = process.env.SLUG;
const OUT = path.resolve(process.argv[2] || 'shots'); fs.mkdirSync(OUT, { recursive: true });
const hide = `.demobar,[class*=demo-bar],#demobar,.toast{display:none!important}`;
const j = async (url, opt = {}) => { const r = await fetch(B + url, { ...opt, headers: { 'content-type': 'application/json', ...(opt.headers || {}) } }); const b = await r.json().catch(() => ({})); if (!r.ok) throw new Error(`${url}: ${r.status} ${JSON.stringify(b).slice(0, 200)}`); return b; };
(async () => {
  if (!ST) throw new Error('SLUG is required');
  const st = await j(`/api/store/${ST}`);
  const prods = st.products.filter((p) => !p.soldOut);
  const want = new RegExp(process.env.PRODUCT || 'birthday', 'i'); const p = prods.find((x) => want.test(x.name)) || prods[0];
  const amount = (p.denominations || [])[Math.min(2, (p.denominations || []).length - 1)] || 5000;
  // a paid order through the test checkout, so the wallet and the terminal have a real card
  const o = await j(`/api/store/${ST}/orders`, { method: 'POST', body: JSON.stringify({ items: [{ productId: p.id, amount, qty: 1, recipient: { name: 'Sam', from: 'Alex', message: process.env.MESSAGE || 'Happy birthday, Sam!' } }], buyer: { email: 'alex@example.com', name: 'Alex Morgan' }, paymentMethod: 'card', channel: 'mobile' }) });
  const ref = new URL(o.checkoutUrl, B).searchParams.get('ref');
  await j('/api/payments/mock/complete', { method: 'POST', body: JSON.stringify({ order: o.orderId, ref, result: 'paid' }) });
  const card = (await j(`/api/store/${ST}/orders/${o.orderId}?t=${encodeURIComponent(o.token)}`)).cards[0];
  const b = await chromium.launch();
  // phone
  const pp = await (await b.newContext({ ...devices['iPhone 15 Pro'] })).newPage();
  const snap = async (url, name, fn) => { await pp.goto(B + url); await pp.addStyleTag({ content: hide }); await pp.waitForTimeout(1800); if (fn) await fn(); await pp.waitForTimeout(600); await pp.screenshot({ path: `${OUT}/${name}.png` }); };
  await snap(`/s/${ST}`, 'ph-store');
  await snap(`/s/${ST}`, 'ph-pdp', async () => { await pp.click(`#designs .tile:has-text(${JSON.stringify(p.name)})`, { timeout: 4000 }).catch(() => pp.click('#designs .tile >> nth=1')).catch(() => pp.click('#designs .tile')); await pp.waitForTimeout(1200);
    await pp.fill('#pdp [name=to]', 'Sam').catch(() => {}); await pp.fill('#pdp [name=from]', 'Alex').catch(() => {});
    await pp.fill('#pdp [name=message]', process.env.MESSAGE || 'Happy birthday, Sam! Treat yourself.').catch(() => {}); await pp.evaluate(() => window.scrollTo(0, 0)); });
  await snap(`/s/${ST}#/w/${card.walletToken}`, 'ph-card');
  // hero card, transparent corners
  const cp = await (await b.newContext({ viewport: { width: 1200, height: 900 }, deviceScaleFactor: 3 })).newPage();
  await cp.goto(`${B}/s/${ST}#/w/${card.walletToken}`); await cp.addStyleTag({ content: hide }); await cp.waitForTimeout(1800);
  const svg = cp.locator('.gc svg').first(); await svg.screenshot({ path: `${OUT}/card.png`, omitBackground: true });
  // desktop
  const dp = await (await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })).newPage();
  await dp.goto(`${B}/s/${ST}`); await dp.addStyleTag({ content: hide }); await dp.waitForTimeout(2000); await dp.screenshot({ path: `${OUT}/dk-store.png` });
  let email = process.env.EMAIL, password = process.env.PASSWORD;
  if (!email) { const info = await j('/api/demo-info'); const row = (info.logins.brand || []).find((r) => !ST || JSON.stringify(r).includes(ST)) || info.logins.brand[0]; [email, password] = row; }
  const lg = await j('/api/admin/login', { method: 'POST', body: JSON.stringify({ email, password }) });
  const tenants = await j('/api/admin/tenants', { headers: { authorization: `Bearer ${lg.token}` } });
  const ten = tenants.find((x) => x.slug === ST) || tenants[0];
  await dp.goto(`${B}/admin/`); await dp.evaluate(([tok, tid]) => { localStorage.setItem('giftos:token', tok); localStorage.setItem('giftos:tenant', tid); }, [lg.token, ten.id]);
  const adm = async (h, name, fn) => { await dp.goto(`${B}/admin/?x=${Math.random()}#${h}`); await dp.addStyleTag({ content: hide }); await dp.waitForTimeout(3500); if (fn) await fn(); await dp.screenshot({ path: `${OUT}/${name}.png` }); };
  await adm('/dashboard', 'dk-dash');
  await adm('/products', 'dk-designs');
  await adm('/branding', 'dk-branding');
  await adm('/terminal', 'dk-term', async () => { await dp.fill('input >> nth=0', card.code).catch(() => {}); await dp.keyboard.press('Enter'); await dp.waitForTimeout(2000); });
  await b.close();
  console.log('shots in', OUT, '·', fs.readdirSync(OUT).join(', '));
})().catch((e) => { console.error(e.message); process.exit(1); });
