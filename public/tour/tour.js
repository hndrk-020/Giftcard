// GiftOS automatic walkthrough.
// Drives the real store and back office (same origin) inside device frames:
// every click, keystroke and payment below happens against the live demo API.

const $ = (s) => document.querySelector(s);
const sleep = (ms) => new Promise((res, rej) => { const t0 = Date.now(); const tick = () => {
  if (run.cancelled) return rej(new Abort());
  if (run.paused) return setTimeout(tick, 120);
  if (Date.now() - t0 >= ms) return res(); setTimeout(tick, Math.min(120, ms));
}; tick(); });
class Abort extends Error {}

const info = await fetch('/api/demo-info').then((r) => r.json()).catch(() => ({ error: 'The demo is not reachable right now.' }));
if (!info.stores) {
  // The backend is unavailable: explain instead of showing an empty dark screen.
  $('#title').textContent = 'The live demo is resting';
  $('#text').textContent = (info.error || 'The demo is temporarily unavailable.') + ' Please try again later.';
  $('#splash').innerHTML = `<div><div class="big">Back soon.</div><div class="sub">${info.error || 'The demo is temporarily unavailable.'}</div>
    <button class="startbtn" id="retry">Try again</button></div>`;
  $('#splash').classList.add('on');
  $('#retry').onclick = () => location.reload();
  throw new Error('demo unavailable');
}
const STORE = info.stores[0]?.slug || 'lumea';
const STORE_NAME = info.stores[0]?.name || 'the demo brand';
const LOGIN = info.logins.platform;

/* ---------------------------------------------------------------- devices */
const dev = { phone: { el: $('#phone'), frame: $('#f-phone'), w: 414, h: 860 }, desk: { el: $('#desk'), frame: $('#f-desk'), w: 1440, h: 940 } };
let current = null;
function fit() {
  const st = $('#stage').getBoundingClientRect();
  for (const d of Object.values(dev)) {
    const s = Math.min((st.width - 40) / d.w, (st.height - 40) / d.h, 1);
    d.el.style.transform = `scale(${s})`;
  }
}
addEventListener('resize', fit);
function show(name) {
  current = name ? dev[name] : null;
  for (const [k, d] of Object.entries(dev)) d.el.classList.toggle('on', k === name);
  $('#splash').classList.toggle('on', !name);
  fit();
}
const doc = () => current.frame.contentDocument;
const win = () => current.frame.contentWindow;
const layer = () => current.el.querySelector('.layer');

let loads = 0;
function load(name, url) {
  const d = dev[name];
  // A unique query string forces a real reload even when only the #hash differs.
  const [path, hash = ''] = url.split('#');
  const src = `${path}${path.includes('?') ? '&' : '?'}tour=${++loads}${hash ? '#' + hash : ''}`;
  if (name === 'desk') $('#url').textContent = location.host + url;
  return new Promise((res) => { d.frame.onload = () => res(); d.frame.src = src; setTimeout(res, 8000); });
}
async function waitFor(sel, { timeout = 12000, text } = {}) {
  const t0 = Date.now();
  for (;;) {
    let el = null;
    try { el = [...doc().querySelectorAll(sel)].find((e) => (!text || e.textContent.includes(text)) && e.getClientRects().length); } catch {}
    if (el) return el;
    if (Date.now() - t0 > timeout) throw new Error('Timed out waiting for ' + sel);
    await sleep(150);
  }
}
async function reveal(el) {
  const r = el.getBoundingClientRect(), vh = win().innerHeight;
  if (r.top < 70 || r.bottom > vh - 90) { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); await sleep(700); }
}
function rectOf(el) { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; }
async function point(el) {
  await reveal(el);
  const r = rectOf(el), c = layer().querySelector('.cursor');
  c.style.transform = `translate(${r.x + Math.min(r.w / 2, 60)}px, ${r.y + r.h / 2}px)`;
  await sleep(750);
}
async function click(sel, opts) {
  const el = typeof sel === 'string' ? await waitFor(sel, opts) : sel;
  await point(el);
  const c = layer().querySelector('.cursor');
  c.classList.remove('click'); void c.offsetWidth; c.classList.add('click');
  await sleep(180);
  el.click();
  await sleep(350);
  return el;
}
async function type(sel, text, { speed = 45, clear = true } = {}) {
  const el = typeof sel === 'string' ? await waitFor(sel) : sel;
  await point(el);
  el.focus({ preventScroll: true });
  if (clear) el.value = '';
  for (const ch of text) {
    el.value += ch;
    el.dispatchEvent(new (win().InputEvent)('input', { bubbles: true, data: ch, inputType: 'insertText' }));
    await sleep(speed + Math.random() * speed);
  }
  el.dispatchEvent(new (win().Event)('change', { bubbles: true }));
  return el;
}
async function setValue(sel, value) {
  const el = typeof sel === 'string' ? await waitFor(sel) : sel;
  await point(el);
  el.value = value;
  el.dispatchEvent(new (win().Event)('input', { bubbles: true }));
  el.dispatchEvent(new (win().Event)('change', { bubbles: true }));
  await sleep(300);
}
async function highlight(sel, label, { pad = 8, opts } = {}) {
  const el = typeof sel === 'string' ? await waitFor(sel, opts) : sel;
  await reveal(el);
  const r = rectOf(el), hl = layer().querySelector('.hl');
  Object.assign(hl.style, { left: r.x - pad + 'px', top: r.y - pad + 'px', width: r.w + pad * 2 + 'px', height: r.h + pad * 2 + 'px' });
  hl.innerHTML = label ? `<b>${label}</b>` : '';
  hl.classList.add('on');
  return el;
}
function unhighlight() { for (const d of Object.values(dev)) d.el.querySelector('.hl').classList.remove('on'); }
function hideCursor() { for (const d of Object.values(dev)) d.el.querySelector('.cursor').style.transform = 'translate(-100px,-100px)'; }
async function scrollTo(y) { win().scrollTo({ top: y, behavior: 'smooth' }); await sleep(800); }
async function hover(el, fx = 0.5, fy = 0.5) {
  const r = el.getBoundingClientRect(), x = r.left + r.width * fx, y = r.top + r.height * fy;
  layer().querySelector('.cursor').style.transform = `translate(${x}px, ${y}px)`;
  await sleep(700);
  el.dispatchEvent(new (win().MouseEvent)('mousemove', { bubbles: true, clientX: x, clientY: y }));
}

/* ---------------------------------------------------------------- shared state */
const state = {};
async function adminLogin() {
  if (state.token) return;
  const r = await fetch('/api/admin/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: LOGIN[0], password: LOGIN[1] }) }).then((x) => x.json());
  state.token = r.token;
  const me = await fetch('/api/admin/me', { headers: { authorization: 'Bearer ' + r.token } }).then((x) => x.json());
  state.tenantId = (me.tenants.find((t) => t.slug === STORE) || me.tenants[0]).id;
}
async function openAdmin(hash, { tenant } = {}) {
  await adminLogin();
  if (tenant === undefined) tenant = state.tenantId;
  localStorage.setItem('giftos:token', state.token);
  localStorage.setItem('giftos:tenant', tenant ?? '');
  localStorage.setItem('giftos:range', '30');
  show('desk');
  await load('desk', '/admin' + hash);
}
// Make sure a freshly bought card exists (when the viewer jumps straight to a later chapter).
async function ensureCard() {
  if (state.card) return state.card;
  const st = await fetch(`/api/store/${STORE}`).then((r) => r.json());
  const p = st.products.find((x) => !x.soldOut) || st.products[0];
  const o = await fetch(`/api/store/${STORE}/orders`, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ items: [{ productId: p.id, amount: p.denominations[2] || p.denominations[0], qty: 1, recipient: { name: 'Sam', from: 'Alex' } }],
      buyer: { email: 'alex@example.com', name: 'Alex' }, paymentMethod: 'ideal', issuer: 'ING', channel: 'mobile' }) }).then((r) => r.json());
  const ref = new URL(o.checkoutUrl, location.origin).searchParams.get('ref');
  await fetch('/api/payments/mock/complete', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ order: o.orderId, ref, result: 'paid' }) });
  return readOrder(o.orderId, o.token);
}
async function readOrder(id, token) {
  const r = await fetch(`/api/store/${STORE}/orders/${id}?t=${encodeURIComponent(token)}`).then((x) => x.json());
  state.card = r.cards[0]; state.order = r.order; state.orderToken = token;
  return state.card;
}
function clearStore() { for (const k of Object.keys(localStorage)) if (!k.startsWith('giftos:tour')) localStorage.removeItem(k); }

/* ---------------------------------------------------------------- the script */
const splash = (html) => { show(null); $('#splash').innerHTML = html; };
const steps = [
  { chap: 'Why', title: 'When one provider goes down, every gift card goes down with it.',
    text: 'Millions of Dutch gift cards stopped working when a single processor was breached. Shops could not sell or accept them, and consumers could not even check a balance.',
    points: ['GiftOS is a white-label gift card platform you can run yourself', 'Consumer store, back office, store terminal and merchant API', 'Your own codes, your own ledger — external providers are optional'],
    async run() {
      splash(`<div><div class="big">Gift cards that keep working.</div>
        <div class="sub">A 3-minute tour of GiftOS. Everything you’ll see is the live demo — real clicks, real API calls, test payments.</div>
        <div class="stats"><div><b>White-label stores</b><span>One platform, every brand</span></div><div><b>Encrypted codes</b><span>AES-256-GCM, HMAC lookup</span></div><div><b>Own ledger</b><span>Every cent traceable</span></div></div></div>`);
      await sleep(7500);
    } },

  { chap: 'Consumer', title: 'A store in the brand’s own look', text: `This is ${STORE_NAME}, a fictional beauty brand. The store is fully themed from the back office: colours, fonts, copy and card designs. It runs on the brand’s own domain.`,
    points: ['Mobile first, works on any device', 'English and Dutch', 'No account needed to buy or check a balance'],
    async run() {
      clearStore(); state.card = null;
      show('phone'); await load('phone', `/s/${STORE}`);
      await waitFor('.tile');
      await sleep(1200);
      await scrollTo(560); await sleep(600);
      await highlight('#designs .filters', 'Designs per occasion');
      await sleep(1800); unhighlight();
      await scrollTo(1250); await sleep(1500);
    } },

  { chap: 'Consumer', title: 'Pick a design, amount and personal message', text: 'Shoppers choose a card, an amount and who it is for. The card preview updates live. It can be emailed, kept for yourself or printed.',
    points: ['Fixed or custom amounts per design', 'Schedule delivery for a birthday', 'Message, sender and recipient on the card'],
    async run() {
      await click('#designs .tile');
      await waitFor('#pdp');
      await sleep(800);
      await click('#amounts .chip:nth-child(3)');
      await type('#pdp [name=name]', 'Sam');
      await type('#pdp [name=from]', 'Alex');
      await type('#pdp [name=email]', 'sam@example.com', { speed: 30 });
      await type('#pdp [name=message]', 'Happy birthday! Treat yourself 🌿', { speed: 30 });
      await sleep(500);
    } },

  { chap: 'Consumer', title: 'Pay with iDEAL, Apple Pay or card', text: 'Checkout is one screen. Payments run through your payment provider; this demo uses a test mode, so no money moves.',
    points: ['Order and stock checked before payment', 'Fulfilment only after a confirmed payment', 'Idempotent: a double click never buys twice'],
    async run() {
      if (current !== dev.phone || !doc().querySelector('[data-act=buy]')) {
        show('phone'); await load('phone', `/s/${STORE}`); await click('#designs .tile'); await waitFor('#pdp'); await click('[data-mode=self]');
      }
      await click('[data-act=buy]');
      await waitFor('#co');
      await sleep(700);
      await type('#co [name=email]', 'alex@example.com', { speed: 30 });
      await type('#co [name=name]', 'Alex de Vries', { speed: 30 });
      await highlight('#co .pay', 'Payment method'); await sleep(1300); unhighlight();
      await click('#co button[type=submit]');
      await waitFor('#pay', { timeout: 15000 });
      await sleep(1200);
      await highlight('#pay', 'Test checkout');
      await sleep(1200); unhighlight();
      await click('#pay');
    } },

  { chap: 'Consumer', title: 'The card arrives instantly', text: 'Right after payment the card is issued from the ledger: balance, code, PIN and expiry date. The buyer can save it to the wallet, print it or forward it.',
    points: ['Codes are generated securely or taken from an uploaded pool', 'Optionally fetched live from a code provider', 'Email to the recipient on the chosen date'],
    async run() {
      if (current !== dev.phone || !/order|mockpay/.test(win().location.href)) {
        await ensureCard(); show('phone'); await load('phone', `/s/${STORE}#/order/${state.order.id}?t=${encodeURIComponent(state.orderToken)}`);
      }
      await waitFor('[data-act=store]', { timeout: 20000 });
      const m = /#\/order\/([^?]+)\?t=([^&]+)/.exec(win().location.hash);
      if (m) await readOrder(m[1], decodeURIComponent(m[2]));
      await sleep(900);
      await highlight('.codebox .bigbal', 'Balance'); await sleep(1500);
      await highlight('.codebox dd.code', 'Code + PIN'); await sleep(1500); unhighlight();
      await click('[data-act=store]');
      await waitFor('.sheet .barcode');
      await sleep(800);
      await highlight('.sheet .barcode', 'Scan at the till'); await sleep(2600); unhighlight();
      await click('.sheet .btn');
    } },

  { chap: 'Consumer', title: 'Spend it online', text: 'The same card works in the brand’s webshop checkout. The balance is updated instantly; if an order costs more than the balance, the card covers what it can and the rest is paid another way.',
    points: ['Partial redemption out of the box', 'Every redemption is a signed ledger entry', 'Balance check without logging in'],
    async run() {
      const c = state.card || await ensureCard();
      if (current !== dev.phone || !win().location.hash.includes('/order/')) { show('phone'); await load('phone', `/s/${STORE}#/spend/${encodeURIComponent(c.walletToken)}`); }
      else await click('a[href^="#/spend/"]');
      await waitFor('#sp');
      await sleep(600);
      await type('#sp [name=amount]', '24,95');
      await click('#sp button');
      await waitFor('#sres .okmsg');
      await sleep(500);
      await highlight('#sres .summary', 'Paid with the gift card'); await sleep(3000); unhighlight();
    } },

  { chap: 'Back office', title: 'One dashboard for sales and liability', text: 'Brands and the platform team log in to the back office. The dashboard shows sales, redemptions, outstanding balance, breakage and anything that needs attention.',
    points: ['Outstanding balance = the liability on your balance sheet', 'Breakage on expired cards', 'Alerts for low code stock and provider problems'],
    async run() {
      await openAdmin('#/dashboard');
      await waitFor('.kpis');
      await sleep(900);
      await highlight('.kpis', 'Key figures, compared with the previous period', { pad: 6 }); await sleep(2400); unhighlight();
      const chart = await waitFor('#lc svg');
      await reveal(chart);
      for (const fx of [0.3, 0.55, 0.8, 0.95]) { await hover(chart, fx, 0.5); await sleep(500); }
      await sleep(600);
      await scrollTo(620); await sleep(1600);
    } },

  { chap: 'Back office', title: 'Every card has a full, immutable history', text: 'Here is the card that was just bought on the phone. Each euro in and out is a ledger line: issue, redemption, top-up, reversal. Support can block, top up or reverse with an audit trail.',
    points: ['Search by code, last 4, email or order', 'Codes stored encrypted, shown only with an audit entry', 'PIN lock after 5 wrong attempts'],
    async run() {
      const c = state.card || await ensureCard();
      await openAdmin(`#/cards/${c.id}`);
      await waitFor('.gcv');
      await sleep(900);
      await highlight('table.t', 'Ledger: issue → online redemption', { pad: 4 }); await sleep(3200); unhighlight();
    } },

  { chap: 'In store', title: 'Accepting cards at the till', text: 'Store staff use a simple terminal in any browser or tablet: scan or type the code, enter the amount, done. Integrations can use the merchant API instead.',
    points: ['Works next to any till system', 'Partial payment and instant void', 'Merchant REST API with scoped keys'],
    async run() {
      const c = state.card || await ensureCard();
      await openAdmin('#/terminal');
      await type('#tl [name=code]', c.code, { speed: 35 });
      await click('#tl button');
      await waitFor('[data-k="1"]');
      for (const k of ['1', '2', '5', '0']) await click(`[data-k="${k}"]`);
      await click('#go');
      await waitFor('.receipt');
      await highlight('.receipt', 'Receipt'); await sleep(2600); unhighlight();
    } },

  { chap: 'Back office', title: 'Design cards without a designer', text: 'Brands create card designs, amounts and validity themselves. Each design picks where its codes come from: generated, an uploaded pool, or a code provider.',
    points: ['Patterns, colours or uploaded artwork', 'Live preview of store, email and wallet', 'Changes go live immediately'],
    async run() {
      await openAdmin('#/products');
      await click('a.prod');
      await waitFor('#pv svg');
      await sleep(600);
      const tpl = await waitFor('#pf [name=template]');
      for (const o of [...tpl.options].slice(0, 3)) { await setValue(tpl, o.value); await sleep(700); }
      await setValue('#pf [name=c1]', '#1f3b2d');
      await setValue('#pf [name=accent]', '#d8b26e');
      await setValue('#pf [name=ink]', '#ffffff');
      await highlight('#pv', 'Live preview'); await sleep(1500); unhighlight();
      await highlight('.radio-cards', 'Code source per design'); await sleep(2200); unhighlight();
    } },

  { chap: 'Back office', title: 'Bring your own codes', text: 'Already have physical cards or codes from another system? Upload them as CSV. Codes are encrypted on upload, duplicates are rejected and low stock raises an alert.',
    points: ['Encrypted at rest (AES-256-GCM)', 'Stock levels per design', 'Batches traceable to the upload'],
    async run() {
      await openAdmin('#/pools');
      await waitFor('table.t');
      await sleep(700);
      await highlight('.card', 'Stock per design', { pad: 4 }); await sleep(2200); unhighlight();
      await highlight('#uf', 'CSV upload'); await sleep(2000); unhighlight();
    } },

  { chap: 'Back office', title: 'Code providers ready, never a single point of failure', text: 'A code provider can supply activated codes at the moment of sale. The connector has retries, automatic reversal on timeouts and a circuit breaker. In this demo it runs in simulation mode.',
    points: ['Mock, sandbox and live modes', 'Auto-reversal if a request times out', 'Circuit breaker + full provider log'],
    async run() {
      await openAdmin('#/integrations');
      await waitFor('#etest');
      await sleep(600);
      await click('#etest');
      await waitFor('#eres .ok, #eres .err', { timeout: 15000 });
      await highlight('#eres', 'Simulated connection test'); await sleep(2400); unhighlight();
    } },

  { chap: 'Back office', title: 'White-label in minutes', text: 'Colours, fonts, copy and domains are set per brand. The preview on the right is the real store, restyled as you type. (Publishing is switched off in the public demo.)',
    points: ['Custom domain per brand', 'Fonts, radius and button style', 'Announcement bar and hero copy'],
    async run() {
      await openAdmin('#/branding');
      const fr = await waitFor('#pvf');
      await new Promise((r) => (fr.contentDocument?.readyState === 'complete' ? setTimeout(r, 800) : fr.addEventListener('load', () => setTimeout(r, 1200), { once: true })));
      const inputs = [...doc().querySelectorAll('#bf [data-c]')];
      const palette = ['#eef2ec', '#ffffff', '#1e2b22', '#5d6b60', '#2f4a3a', '#ffffff', '#b08d57', '#d6ddd3', '#e3eadf'];
      for (let i = 0; i < Math.min(inputs.length, palette.length); i++) await setValue(inputs[i], palette[i]);
      await type('#bf [name=title]', 'Give something that never expires', { speed: 30 });
      await highlight('#pvf', 'Live store preview', { pad: 2 }); await sleep(2600); unhighlight();
    } },

  { chap: 'Platform', title: 'Many brands, one platform', text: 'The platform team sees every brand side by side: sales, cards and outstanding balance per tenant. Each brand only ever sees its own data.',
    points: ['Strict tenant isolation in every query', 'Roles: platform admin, brand admin, store staff', 'Audit log of every sensitive action'],
    async run() {
      await openAdmin('#/dashboard', { tenant: '' });
      await waitFor('[data-ten]');
      await sleep(600);
      const row = await waitFor('[data-ten]');
      await highlight(row.closest('.card'), 'All tenants', { pad: 4 }); await sleep(3200); unhighlight();
    } },

  { chap: 'Next', title: 'Try it yourself', text: 'Everything you just saw is live. Open the store, buy a card with the test bank, then check it in the back office. Demo data resets every night.',
    points: [], cta: true,
    async run() {
      hideCursor();
      splash(`<div><div class="big">Ready when your gift cards need to keep working.</div>
        <div class="sub">Open the demo store or the back office and click around — nothing you do here costs money.</div></div>`);
      await sleep(15000);
    } },
];

/* ---------------------------------------------------------------- player */
const run = { i: 0, paused: false, cancelled: false, token: 0 };
const chapters = [...new Set(steps.map((s) => s.chap))];
$('#chapters').innerHTML = chapters.map((c) => `<button data-ch="${c}">${c}</button>`).join('');
$('#chapters').addEventListener('click', (e) => { const b = e.target.closest('[data-ch]'); if (b) go(steps.findIndex((s) => s.chap === b.dataset.ch)); });

function caption(s, i) {
  $('#chap').textContent = s.chap;
  $('#title').textContent = s.title;
  $('#text').textContent = s.text;
  $('#points').innerHTML = s.points.map((p) => `<li>${p}</li>`).join('');
  $('#cta').innerHTML = s.cta ? `<a href="/s/${STORE}">Open the demo store</a><a class="sec" href="/admin">Open the back office</a><button class="sec" id="again">↺ Watch again</button>` : '';
  if (s.cta) $('#again').onclick = () => go(0);
  for (const el of ['#chap', '#title', '#text', '#points']) { $(el).classList.remove('fade'); void $(el).offsetWidth; $(el).classList.add('fade'); }
  $('#stepno').textContent = `Step ${i + 1} of ${steps.length}`;
  $('#prog').style.width = `${((i + 1) / steps.length) * 100}%`;
  document.querySelectorAll('[data-ch]').forEach((b) => b.classList.toggle('on', b.dataset.ch === s.chap));
}

async function play(from) {
  const my = ++run.token;
  run.cancelled = false;
  for (let i = from; i < steps.length; i++) {
    if (my !== run.token) return;
    run.i = i; caption(steps[i], i); unhighlight();
    history.replaceState(null, '', `#${i + 1}`);
    try { await steps[i].run(); await sleep(900); }
    catch (e) {
      if (e instanceof Abort || my !== run.token) return;
      console.warn('Step', i + 1, 'skipped:', e.message);
      await sleep(400).catch(() => {});
    }
  }
}
function go(i) {
  i = Math.max(0, Math.min(steps.length - 1, i));
  run.cancelled = true; run.paused = false; setPlayIcon();
  setTimeout(() => play(i), 160);
}
function setPlayIcon() { $('#play').textContent = run.paused ? '▶' : '❚❚'; $('#play').setAttribute('aria-label', run.paused ? 'Play' : 'Pause'); }
$('#play').onclick = () => { run.paused = !run.paused; setPlayIcon(); };
$('#next').onclick = () => go(run.i + 1);
$('#prev').onclick = () => go(run.i - 1);
addEventListener('keydown', (e) => {
  if (e.key === ' ') { e.preventDefault(); $('#play').click(); }
  if (e.key === 'ArrowRight') go(run.i + 1);
  if (e.key === 'ArrowLeft') go(run.i - 1);
});

fit();
const start = Math.max(0, (parseInt(location.hash.slice(1), 10) || 1) - 1);
play(Math.min(start, steps.length - 1));
