import { cardSVG, eur, esc } from '/shared/cardart.js';
import { code128SVG } from '/shared/barcode.js';

/* ------------------------------------------------------------------ setup */
const slug = location.pathname.match(/^\/s\/([a-z0-9-]+)/)?.[1] || location.hostname;
const base = location.pathname.startsWith('/s/') ? `/s/${slug}` : '';
const app = document.getElementById('app');
const S = { tenant: null, products: [], methods: [], pdp: null };
const KEY = (k) => `giftos:${slug}:${k}`;
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(KEY(k))) ?? d; } catch { return d; } };
const save = (k, v) => localStorage.setItem(KEY(k), JSON.stringify(v));
let bag = load('bag', []);
let wallet = load('wallet', []); // wallet tokens (no raw codes stored on device)

async function api(path, opts = {}) {
  const res = await fetch(`/api/store/${slug}${path}`, { headers: { 'content-type': 'application/json' }, ...opts, body: opts.body ? JSON.stringify(opts.body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Something went wrong');
  return data;
}

/* ------------------------------------------------------------------ i18n */
const DICT = {
  en: {
    shop: 'Gift cards', balance: 'Check balance', wallet: 'My cards', bag: 'Bag', choose: 'Choose your design', all: 'All',
    how: 'How it works', how1: 'Pick a design and an amount', how2: 'Add a personal message — send now or schedule it', how3: 'They receive it instantly and can spend it in store or online',
    haveCard: 'Already have a gift card?', haveCardSub: 'Check your balance, keep your cards in one place and use them in store or online.',
    shopNow: 'Shop gift cards', amount: 'Amount', other: 'Other amount', delivery: 'Delivery', toSomeone: 'Email to someone', toMe: 'Send to me', print: 'Print at home',
    recipName: "Recipient's name", recipEmail: "Recipient's email", from: 'From', message: 'Personal message', when: 'When', now: 'Right away', later: 'Pick a date',
    quantity: 'Quantity', addBag: 'Add to bag', buyNow: 'Buy now', flip: 'Flip card', added: 'Added to your bag', from_: 'From',
    yourBag: 'Your bag', empty: 'Your bag is empty', remove: 'Remove', subtotal: 'Subtotal', fees: 'Service fee', free: 'Free', total: 'Total',
    yourDetails: 'Your details', email: 'Email address', emailHint: 'We send your order confirmation and receipts here', name: 'Full name',
    payWith: 'Payment method', bank: 'Choose your bank', pay: 'Pay', secure: 'Secure payment · Your card codes are encrypted',
    thanks: 'Thank you for your order', processing: 'Processing your payment…', failed: 'Your payment was not completed', tryAgain: 'Back to bag',
    code: 'Card number', pin: 'PIN', show: 'Show', hide: 'Hide', copy: 'Copy', copied: 'Copied', saveWallet: 'Save to my cards', saved: 'Saved to My cards',
    useStore: 'Use in store', spendOnline: 'Spend online', value: 'Value', validUntil: 'Valid until', available: 'Available balance', of: 'of',
    check: 'Check balance', codeLbl: 'Gift card number', codeHint: '16 characters, on your email or the back of the card', pinLbl: 'PIN', pinHint: '6 digits, scratch the back of a physical card',
    history: 'Transactions', noCards: 'No cards saved yet. Check a balance or buy a card and it will appear here.', showAtTill: 'Show this barcode at the till',
    close: 'Close', status: 'Status', sentTo: 'Sent to', deliverOn: 'Delivered on', removeCard: 'Remove from this device', checkout: 'Checkout',
    spendTitle: 'Pay with your gift card', spendSub: 'Demo of an online checkout: the shop redeems the amount from your card via the merchant API.', orderAmount: 'Order amount',
    payGift: 'Pay with gift card', paidGift: 'Paid with gift card', stillToPay: 'Still to pay', printCard: 'Print', toWhom: 'For', orderNo: 'Order',
    demoBar: 'Demo store — fictional brand, test payments only. Please don’t enter real personal data.', demoTour: 'Watch the walkthrough →', soldOut: 'Temporarily sold out', tx_issue: 'Card activated', tx_redeem: 'Purchase', tx_topup: 'Value added', tx_refund: 'Refund', tx_adjust: 'Correction', tx_reversal: 'Purchase reversed', tx_void: 'Card cancelled', tx_expire: 'Expired',
  },
  nl: {
    shop: 'Cadeaukaarten', balance: 'Saldo checken', wallet: 'Mijn kaarten', bag: 'Winkelmand', choose: 'Kies je ontwerp', all: 'Alles',
    how: 'Zo werkt het', how1: 'Kies een ontwerp en een bedrag', how2: 'Voeg een persoonlijk bericht toe — verstuur direct of later', how3: 'De ontvanger krijgt de kaart direct en besteedt hem in de winkel of online',
    haveCard: 'Heb je al een cadeaukaart?', haveCardSub: 'Check je saldo, bewaar je kaarten op één plek en gebruik ze in de winkel of online.',
    shopNow: 'Bekijk cadeaukaarten', amount: 'Bedrag', other: 'Ander bedrag', delivery: 'Bezorging', toSomeone: 'E-mail naar iemand', toMe: 'Naar mijzelf', print: 'Zelf printen',
    recipName: 'Naam ontvanger', recipEmail: 'E-mail ontvanger', from: 'Van', message: 'Persoonlijk bericht', when: 'Wanneer', now: 'Direct', later: 'Kies een datum',
    quantity: 'Aantal', addBag: 'In winkelmand', buyNow: 'Direct kopen', flip: 'Draai kaart', added: 'Toegevoegd aan je winkelmand', from_: 'Vanaf',
    yourBag: 'Je winkelmand', empty: 'Je winkelmand is leeg', remove: 'Verwijderen', subtotal: 'Subtotaal', fees: 'Servicekosten', free: 'Gratis', total: 'Totaal',
    yourDetails: 'Jouw gegevens', email: 'E-mailadres', emailHint: 'Hier sturen we je bevestiging naartoe', name: 'Naam',
    payWith: 'Betaalmethode', bank: 'Kies je bank', pay: 'Betalen', secure: 'Veilig betalen · Kaartcodes worden versleuteld opgeslagen',
    thanks: 'Bedankt voor je bestelling', processing: 'Betaling wordt verwerkt…', failed: 'Je betaling is niet gelukt', tryAgain: 'Terug naar winkelmand',
    code: 'Kaartnummer', pin: 'Pincode', show: 'Toon', hide: 'Verberg', copy: 'Kopieer', copied: 'Gekopieerd', saveWallet: 'Bewaar in Mijn kaarten', saved: 'Bewaard in Mijn kaarten',
    useStore: 'In de winkel', spendOnline: 'Online besteden', value: 'Waarde', validUntil: 'Geldig tot', available: 'Beschikbaar saldo', of: 'van',
    check: 'Saldo checken', codeLbl: 'Kaartnummer', codeHint: '16 tekens, in je e-mail of op de achterkant van de kaart', pinLbl: 'Pincode', pinHint: '6 cijfers, kras de achterkant van een fysieke kaart',
    history: 'Transacties', noCards: 'Nog geen kaarten bewaard. Check een saldo of koop een kaart en hij verschijnt hier.', showAtTill: 'Laat deze barcode zien bij de kassa',
    close: 'Sluiten', status: 'Status', sentTo: 'Verstuurd naar', deliverOn: 'Bezorging op', removeCard: 'Verwijder van dit apparaat', checkout: 'Afrekenen',
    spendTitle: 'Betaal met je cadeaukaart', spendSub: 'Demo van een online checkout: de webshop schrijft het bedrag af via de merchant API.', orderAmount: 'Orderbedrag',
    payGift: 'Betaal met cadeaukaart', paidGift: 'Betaald met cadeaukaart', stillToPay: 'Nog te betalen', printCard: 'Printen', toWhom: 'Voor', orderNo: 'Bestelling',
    demoBar: 'Demowinkel — fictief merk, alleen testbetalingen. Vul geen echte persoonsgegevens in.', demoTour: 'Bekijk de rondleiding →', soldOut: 'Tijdelijk uitverkocht', tx_issue: 'Kaart geactiveerd', tx_redeem: 'Aankoop', tx_topup: 'Waarde toegevoegd', tx_refund: 'Terugbetaling', tx_adjust: 'Correctie', tx_reversal: 'Aankoop teruggedraaid', tx_void: 'Kaart geannuleerd', tx_expire: 'Verlopen',
  },
};
let L = DICT.en;
const t = (k) => L[k] ?? DICT.en[k] ?? k;
const money = (c) => eur(c, { currency: S.tenant?.settings.currency, compact: true });
const date = (iso) => new Date(iso).toLocaleDateString(S.tenant?.settings.locale === 'nl' ? 'nl-NL' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
const brand = () => S.tenant.theme.wordmark || S.tenant.name;
const art = (p, opts = {}) => `<div class="gc">${cardSVG(p.design, { brand: brand(), logo: S.tenant.theme.logo, seed: p.id, image: p.image, ...opts })}</div>`;
const isMobile = () => matchMedia('(max-width: 860px)').matches;

function toast(msg) {
  document.querySelector('.toast')?.remove();
  const el = Object.assign(document.createElement('div'), { className: 'toast', textContent: msg, role: 'status' });
  document.body.append(el); setTimeout(() => el.remove(), 2400);
}

/* ------------------------------------------------------------------ theme */
function applyTheme(th) {
  const c = th.colors || {}, r = document.documentElement.style;
  const map = { bg: '--bg', surface: '--surface', text: '--text', muted: '--muted', primary: '--primary', primaryText: '--primary-text', accent: '--accent', border: '--border', soft: '--soft' };
  for (const [k, v] of Object.entries(map)) if (c[k]) r.setProperty(v, c[k]);
  if (th.fonts?.head) r.setProperty('--font-head', th.fonts.head);
  if (th.fonts?.body) r.setProperty('--font-body', th.fonts.body);
  // Web fonts imported from the brand's own website (Google Fonts only; allowed by the CSP)
  document.querySelectorAll('link[data-brandfont]').forEach((l) => { if (!(th.fontImport || []).includes(l.href)) l.remove(); });
  for (const href of th.fontImport || []) {
    if (!/^https:\/\/fonts\.googleapis\.com\//.test(href) || document.querySelector(`link[data-brandfont][href="${CSS.escape(href)}"]`)) continue;
    const l = Object.assign(document.createElement('link'), { rel: 'stylesheet', href }); l.dataset.brandfont = '1'; document.head.append(l);
  }
  r.setProperty('--radius', (th.radius ?? 0) + 'px');
  r.setProperty('--btn-case', th.buttonCase === 'uppercase' ? 'uppercase' : 'none');
  r.setProperty('--btn-track', th.buttonCase === 'uppercase' ? '.14em' : '.01em');
  document.querySelector('meta[name=theme-color]').content = c.bg || '#fff';
  document.title = `${S.tenant.name} — ${t('shop')}`;
  document.documentElement.lang = S.tenant.settings.locale || 'en';
}

/* ------------------------------------------------------------------ layout */
const ICONS = {
  shop: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="3" y="8" width="18" height="13"/><path d="M3 12h18M12 8v13M12 8c-2-4-6-4-6-1.5S9 8 12 8Zm0 0c2-4 6-4 6-1.5S15 8 12 8Z"/></svg>',
  balance: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg>',
  wallet: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18M7 15h4"/></svg>',
  bag: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M5 8h14l-1 13H6L5 8Z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/></svg>',
};
const bagCount = () => bag.reduce((s, l) => s + l.qty, 0);
function layout(content, active) {
  const th = S.tenant.theme;
  const n = bagCount();
  const link = (href, key, cls = '') => `<a href="#/${href}" class="${active === key ? 'on' : ''} ${cls}">${t(key)}</a>`;
  return `
  ${S.demo ? `<div class="demobar">${t('demoBar')} <a href="/tour">${t('demoTour')}</a></div>` : ''}
  ${th.announcement ? `<div class="announce">${esc(th.announcement)}</div>` : ''}
  <header class="top"><div class="top-in">
    <nav class="nav left" aria-label="Main">${link('', 'shop')}${link('balance', 'balance')}${link('wallet', 'wallet')}</nav>
    <a class="wordmark${th.logo ? ' has-logo' : ''}" href="#/">${th.logo ? `<img src="${esc(th.logo)}" alt="${esc(brand())}">` : esc(brand())}<small>${esc(th.tagline || '')}</small></a>
    <nav class="nav right"><a href="#/bag" class="bagbtn ${active === 'bag' ? 'on' : ''}" aria-label="${t('bag')}">${ICONS.bag}<span class="hide-m">${t('bag')}</span>${n ? `<span class="count">${n}</span>` : ''}</a></nav>
  </div></header>
  <main id="main">${content}</main>
  <footer class="foot">${esc(S.tenant.name)} · ${t('shop')}${S.tenant.settings.supportEmail ? ` · ${esc(S.tenant.settings.supportEmail)}` : ''}<br><span style="opacity:.7">Secured gift card platform · white-label by GiftOS</span></footer>
  <nav class="tabbar" aria-label="App">
    ${['shop:', 'balance:balance', 'wallet:wallet', 'bag:bag'].map((x) => { const [k, h] = x.split(':'); return `<a href="#/${h}" class="${active === k ? 'on' : ''}">${ICONS[k]}${t(k)}${k === 'bag' && n ? `<span class="count">${n}</span>` : ''}</a>`; }).join('')}
  </nav>`;
}

/* ------------------------------------------------------------------ views */
function viewHome() {
  const p = S.products;
  const cats = [...new Set(p.map((x) => x.category))];
  const th = S.tenant.theme, hero = th.hero || {};
  const min = Math.min(...p.flatMap((x) => [...x.denominations, x.allowCustom ? x.min : Infinity]));
  const tiles = (cat) => p.filter((x) => !cat || x.category === cat).map((x) => `
    <a class="tile" href="#/card/${x.id}">${art(x)}<h3>${esc(x.name)}</h3><p>${x.soldOut ? t('soldOut') + ' · ' : ''}${t('from_')} ${money(Math.min(...x.denominations, x.allowCustom ? x.min : Infinity))}</p></a>`).join('');
  const html = `
  <section class="hero">
    <div>
      <div class="eyebrow">${esc(hero.eyebrow || t('shop'))}</div>
      <h1 style="margin-top:14px">${esc(hero.title || t('shop'))}</h1>
      <p class="lead">${esc(hero.subtitle || '')}</p>
      <div class="cta"><a class="btn" href="#/card/${p[0]?.id}">${t('shopNow')}</a><a class="btn ghost" href="#/balance">${t('balance')}</a></div>
    </div>
    <div class="stack" aria-hidden="true">${p.slice(0, 3).map((x, i) => art(x, { amount: money([5000, 2500, 10000][i] || 5000) })).join('')}</div>
  </section>
  <div class="usps">${(th.usp || []).map((u, i) => `<div><b>${['✦', '◇', '○'][i] || '·'}</b>${esc(u)}</div>`).join('')}</div>
  <section class="section" id="designs">
    <div class="section-head"><div><div class="eyebrow">${t('from_')} ${money(min)}</div><h2 style="margin-top:6px">${t('choose')}</h2></div></div>
    <div class="filters" role="tablist">${['', ...cats].map((c, i) => `<button data-cat="${esc(c)}" class="${i ? '' : 'on'}" role="tab">${esc(c || t('all'))}</button>`).join('')}</div>
    <div class="grid" id="grid" style="margin-top:22px">${tiles('')}</div>
  </section>
  <section class="section"><h2 class="center" style="margin-bottom:26px">${t('how')}</h2>
    <div class="steps"><div>${t('how1')}</div><div>${t('how2')}</div><div>${t('how3')}</div></div></section>
  <div class="band"><div class="band-in"><div><h2>${t('haveCard')}</h2><p class="muted" style="max-width:520px">${t('haveCardSub')}</p></div>
    <a class="btn" href="#/balance">${t('balance')}</a></div></div>`;
  render(layout(html, 'shop'));
  app.querySelector('.filters').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    app.querySelectorAll('.filters button').forEach((x) => x.classList.toggle('on', x === b));
    app.querySelector('#grid').innerHTML = tiles(b.dataset.cat);
  });
}

function viewProduct(id) {
  const p = S.products.find((x) => x.id === id) || S.products[0];
  if (!S.pdp || S.pdp.id !== p.id) {
    S.pdp = { id: p.id, amount: p.denominations[Math.min(2, p.denominations.length - 1)] || p.min, custom: '', mode: 'email', name: '', email: '', from: '', message: '', when: 'now', date: '', qty: 1, back: false };
  }
  const f = S.pdp;
  const today = new Date().toISOString().slice(0, 10);
  const html = `
  <div class="crumbs"><a href="#/">${t('shop')}</a> / ${esc(p.name)}</div>
  <div class="pdp">
    <div class="pdp-media">
      <div class="flip ${f.back ? 'back' : ''}" id="flip"><div class="flip-in">
        <div class="face" id="front">${art(p, { amount: money(f.amount) })}</div>
        <div class="rear gc" id="rear"></div>
      </div></div>
      <div style="display:flex;justify-content:space-between;align-items:center;margin-top:14px">
        <button class="link" data-act="flip">↻ ${t('flip')}</button><span class="muted" style="font-size:13px">${t('validUntil')} ${date(new Date(Date.now() + p.validityMonths * 30.4 * 864e5).toISOString())}</span></div>
      <div class="thumbs">${S.products.map((x) => `<a href="#/card/${x.id}" class="${x.id === p.id ? 'on' : ''}" aria-label="${esc(x.name)}">${art(x, { showLabel: false })}</a>`).join('')}</div>
    </div>
    <form id="pdp" novalidate>
      <div class="eyebrow">${esc(p.category)}</div>
      <h1 style="margin-top:8px">${esc(p.name)}</h1>
      <div class="price" id="price">${money(f.amount * f.qty)}</div>
      <p class="muted" style="margin-top:-12px">${esc(p.description)}</p>
      <div class="block"><div class="lbl">${t('amount')}</div>
        <div class="chips" id="amounts">${p.denominations.map((d) => `<button type="button" class="chip ${!f.custom && f.amount === d ? 'on' : ''}" data-amt="${d}">${money(d)}</button>`).join('')}</div>
        ${p.allowCustom ? `<label class="f" style="margin:14px 0 0"><span>${t('other')} (${money(p.min)} – ${money(p.max)})</span>
          <input class="in" name="custom" inputmode="decimal" placeholder="€" value="${esc(f.custom)}"></label>` : ''}
      </div>
      <div class="block"><div class="lbl">${t('delivery')}</div>
        <div class="seg" id="mode">${[['email', 'toSomeone'], ['self', 'toMe'], ['print', 'print']].map(([k, l]) => `<button type="button" data-mode="${k}" class="${f.mode === k ? 'on' : ''}">${t(l)}</button>`).join('')}</div>
        <div style="margin-top:18px">
          <div class="row2"><label class="f"><span>${t('recipName')}</span><input class="in" name="name" maxlength="80" value="${esc(f.name)}" autocomplete="off"></label>
            <label class="f"><span>${t('from')}</span><input class="in" name="from" maxlength="80" value="${esc(f.from)}" autocomplete="name"></label></div>
          ${f.mode === 'email' ? `<label class="f"><span>${t('recipEmail')}</span><input class="in" name="email" type="email" maxlength="160" value="${esc(f.email)}" autocomplete="off"></label>` : ''}
          <label class="f"><span>${t('message')} <em style="float:right;font-style:normal" id="cnt">${f.message.length}/300</em></span><textarea class="in" name="message" maxlength="300">${esc(f.message)}</textarea></label>
          ${f.mode === 'email' ? `<div class="lbl" style="font-size:12px;letter-spacing:.14em;text-transform:uppercase;margin-bottom:10px">${t('when')}</div>
            <div class="seg" id="when"><button type="button" data-when="now" class="${f.when === 'now' ? 'on' : ''}">${t('now')}</button><button type="button" data-when="later" class="${f.when === 'later' ? 'on' : ''}">${t('later')}</button></div>
            ${f.when === 'later' ? `<input class="in" type="date" name="date" min="${today}" value="${esc(f.date || today)}" style="margin-top:10px">` : ''}` : ''}
        </div>
      </div>
      <div class="block"><div class="lbl">${t('quantity')}</div>
        <div class="qty"><button type="button" data-q="-1" aria-label="-">−</button><span id="qty">${f.qty}</span><button type="button" data-q="1" aria-label="+">+</button></div></div>
      <div id="perr"></div>
      <div class="sticky-buy"><button type="button" class="btn ghost" data-act="add" ${p.soldOut ? 'disabled hidden' : ''}>${t('addBag')}</button>${p.soldOut ? `<div class="err" style="flex:1;margin:0">${t('soldOut')}</div>` : ''}<button type="button" class="btn" data-act="buy" ${p.soldOut ? 'disabled' : ''}>${t('buyNow')} · <span id="price2">${money(f.amount * f.qty)}</span></button></div>
    </form>
  </div>`;
  render(layout(html, 'shop'));
  const form = app.querySelector('#pdp');
  const updRear = () => {
    app.querySelector('#rear').innerHTML = `<div class="to">${t('toWhom')} ${esc(f.name || '…')}</div><div class="msg">“${esc(f.message || '…')}”</div><div class="to">— ${esc(f.from || '…')}</div>`;
  };
  const upd = () => {
    app.querySelector('#front').innerHTML = art(p, { amount: money(f.amount) });
    app.querySelector('#price').textContent = money(f.amount * f.qty);
    app.querySelector('#price2').textContent = money(f.amount * f.qty);
    app.querySelector('#qty').textContent = f.qty;
    updRear();
  };
  updRear();
  form.addEventListener('input', (e) => {
    const el = e.target;
    if (el.name === 'custom') {
      f.custom = el.value;
      const v = Math.round(parseFloat(el.value.replace(',', '.')) * 100);
      if (v >= p.min && v <= p.max) f.amount = v;
      app.querySelectorAll('#amounts .chip').forEach((c) => c.classList.toggle('on', !f.custom && +c.dataset.amt === f.amount));
    } else if (el.name) f[el.name] = el.value;
    if (el.name === 'message') { app.querySelector('#cnt').textContent = `${el.value.length}/300`; if (!f.back) { f.back = true; app.querySelector('#flip').classList.add('back'); } }
    if (el.name === 'name' || el.name === 'from') updRear();
    upd();
  });
  form.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.amt) { f.amount = +b.dataset.amt; f.custom = ''; const ci = form.querySelector('[name=custom]'); if (ci) ci.value = ''; app.querySelectorAll('#amounts .chip').forEach((c) => c.classList.toggle('on', c === b)); f.back = false; app.querySelector('#flip').classList.remove('back'); upd(); }
    if (b.dataset.mode) { f.mode = b.dataset.mode; viewProduct(p.id); }
    if (b.dataset.when) { f.when = b.dataset.when; viewProduct(p.id); }
    if (b.dataset.q) { f.qty = Math.max(1, Math.min(20, f.qty + +b.dataset.q)); upd(); }
    if (b.dataset.act === 'add' || b.dataset.act === 'buy') {
      const err = validatePdp(p, f);
      app.querySelector('#perr').innerHTML = err ? `<div class="err">${esc(err)}</div>` : '';
      if (err) return;
      bag.push({ key: Math.random().toString(36).slice(2), productId: p.id, amount: f.amount, qty: f.qty,
        recipient: { name: f.name, email: f.mode === 'email' ? f.email : '', from: f.from, message: f.message, deliveryDate: f.mode === 'email' && f.when === 'later' ? f.date : null }, mode: f.mode });
      save('bag', bag); S.pdp = null;
      if (b.dataset.act === 'buy') location.hash = '#/bag'; else { toast(t('added')); viewProduct(p.id); }
    }
  });
  app.querySelector('[data-act=flip]').onclick = () => { f.back = !f.back; app.querySelector('#flip').classList.toggle('back', f.back); };
}
function validatePdp(p, f) {
  if (f.custom) { const v = Math.round(parseFloat(f.custom.replace(',', '.')) * 100); if (!(v >= p.min && v <= p.max)) return `${t('amount')}: ${money(p.min)} – ${money(p.max)}`; }
  if (f.mode === 'email' && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email)) return `${t('recipEmail')}?`;
  return '';
}

function viewBag() {
  const lines = bag.map((l) => ({ ...l, p: S.products.find((x) => x.id === l.productId) })).filter((l) => l.p);
  const total = lines.reduce((s, l) => s + l.amount * l.qty, 0);
  if (!lines.length) return render(layout(`<div class="narrow"><h1>${t('yourBag')}</h1><div class="empty" style="margin-top:24px">${t('empty')}<br><br><a class="btn" href="#/">${t('shopNow')}</a></div></div>`, 'bag'));
  const me = load('buyer', {});
  const html = `
  <div class="two">
    <div><h1>${t('yourBag')}</h1>
      ${lines.map((l) => `<div class="line">${art(l.p, { showLabel: false })}
        <div><h3>${esc(l.p.name)}</h3><div class="meta">${money(l.amount)} × ${l.qty}</div>
          <div class="meta">${l.recipient.email ? `${t('sentTo')} ${esc(l.recipient.email)}` : t(l.mode === 'print' ? 'print' : 'toMe')}${l.recipient.deliveryDate ? ` · ${t('deliverOn')} ${date(l.recipient.deliveryDate)}` : ''}</div>
          ${l.recipient.message ? `<div class="meta" style="font-style:italic">“${esc(l.recipient.message.slice(0, 80))}${l.recipient.message.length > 80 ? '…' : ''}”</div>` : ''}
          <button class="link" data-rm="${l.key}" style="margin-top:8px">${t('remove')}</button></div>
        <div>${money(l.amount * l.qty)}</div></div>`).join('')}
    </div>
    <form class="summary" id="co" novalidate>
      <h3 style="margin-bottom:12px">${t('checkout')}</h3>
      <div class="sumrow"><span>${t('subtotal')}</span><span>${money(total)}</span></div>
      <div class="sumrow"><span>${t('fees')}</span><span>${t('free')}</span></div>
      <div class="sumrow total"><span>${t('total')}</span><b>${money(total)}</b></div>
      <div style="margin-top:20px"><label class="f"><span>${t('email')}</span><input class="in" type="email" name="email" required autocomplete="email" value="${esc(me.email || '')}"><div class="hint">${t('emailHint')}</div></label>
        <label class="f"><span>${t('name')}</span><input class="in" name="name" autocomplete="name" value="${esc(me.name || '')}"></label></div>
      <div class="lbl" style="font-size:12px;letter-spacing:.14em;text-transform:uppercase">${t('payWith')}</div>
      <div class="pay">${S.methods.map((m, i) => `<label><input type="radio" name="method" value="${m.id}" ${i ? '' : 'checked'}><span class="pm ${m.id}">${m.label.slice(0, 5).toUpperCase()}</span>${esc(m.label)}</label>`).join('')}</div>
      <div id="issuer"><label class="f"><span>${t('bank')}</span><select class="in" name="issuer">${S.methods[0].issuers.map((i) => `<option>${esc(i)}</option>`).join('')}</select></label></div>
      <div id="cerr"></div>
      <button class="btn block" type="submit">${t('pay')} ${money(total)}</button>
      <div class="trust"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="4" y="10" width="16" height="11"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>${t('secure')}</div>
    </form>
  </div>`;
  render(layout(html, 'bag'));
  app.querySelectorAll('[data-rm]').forEach((b) => (b.onclick = () => { bag = bag.filter((x) => x.key !== b.dataset.rm); save('bag', bag); viewBag(); }));
  const form = app.querySelector('#co');
  form.addEventListener('change', () => { app.querySelector('#issuer').style.display = form.method.value === 'ideal' ? '' : 'none'; });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.querySelector('button[type=submit]'); btn.disabled = true;
    try {
      save('buyer', { email: form.email.value, name: form.name.value });
      const res = await api('/orders', { method: 'POST', body: {
        items: lines.map((l) => ({ productId: l.productId, amount: l.amount, qty: l.qty, recipient: l.recipient })),
        buyer: { email: form.email.value, name: form.name.value }, paymentMethod: form.method.value, issuer: form.issuer?.value, channel: isMobile() ? 'mobile' : 'web' } });
      save('pending', { id: res.orderId, token: res.token });
      location.href = res.checkoutUrl;
    } catch (err) { app.querySelector('#cerr').innerHTML = `<div class="err">${esc(err.message)}</div>`; btn.disabled = false; }
  });
}

async function viewOrder(id, token) {
  render(layout(`<div class="narrow center"><div class="eyebrow">${t('processing')}</div></div>`, ''));
  let data;
  for (let i = 0; i < 20; i++) {
    data = await api(`/orders/${id}?t=${encodeURIComponent(token)}`).catch(() => null);
    if (!data || data.order.status !== 'pending') break;
    await new Promise((r) => setTimeout(r, 700));
  }
  if (!data) return render(layout(`<div class="narrow"><div class="err">Order not found</div></div>`, ''));
  if (data.order.status !== 'paid') return render(layout(`<div class="narrow center"><h1>${t('failed')}</h1><p class="muted">${t('orderNo')} ${esc(data.order.number)}</p><a class="btn" href="#/bag">${t('tryAgain')}</a></div>`, 'bag'));
  bag = []; save('bag', bag);
  // Cards bought for yourself (no recipient email) are kept in My cards on this device.
  for (const c of data.cards) if (!wallet.includes(c.walletToken)) wallet.push(c.walletToken);
  save('wallet', wallet);
  const html = `<div class="narrow">
    <div class="center"><div class="eyebrow">${t('orderNo')} ${esc(data.order.number)}</div><h1 style="margin:10px 0">${t('thanks')}</h1>
    <p class="muted">${t('sentTo')} ${esc(data.order.buyerEmail)} · ${t('saved')}</p></div>
    ${data.cards.map((c, i) => `<div style="margin-top:36px" class="reveal">${cardBlock(c)}</div>`).join('')}
  </div>`;
  render(layout(html, ''));
  bindCardBlocks(data.cards);
}

function cardBlock(c, { full = true } = {}) {
  const p = c.product || { id: c.id, design: {}, name: 'Gift card' };
  const pct = c.initialValue ? Math.round((c.balance / Math.max(c.initialValue, c.balance)) * 100) : 0;
  return `<div data-card="${c.id}">
    ${art({ ...p, id: p.id }, { amount: money(c.initialValue) })}
    <div class="codebox">
      <div class="eyebrow">${t('available')}</div>
      <div class="bigbal">${money(c.balance)}</div>
      <div class="bar" aria-hidden="true"><i style="width:${pct}%"></i></div>
      <div class="muted" style="font-size:13px">${money(c.balance)} ${t('of')} ${money(c.initialValue)} · <span class="status ${c.status}">${esc(c.status)}</span></div>
      <dl class="kv">
        <dt>${t('code')}</dt><dd class="code" style="font-family:ui-monospace,Menlo,monospace">${esc(c.code)}</dd>
        ${c.pin ? `<dt>${t('pin')}</dt><dd><span data-pin hidden>${esc(c.pin)}</span><span data-pinmask>••••••</span> <button class="link" data-act="pin">${t('show')}</button></dd>` : ''}
        <dt>${t('validUntil')}</dt><dd>${date(c.expiresAt)}</dd>
        ${c.recipientName ? `<dt>${t('toWhom')}</dt><dd>${esc(c.recipientName)}</dd>` : ''}
      </dl>
      ${full ? `<div class="actions">
        <button class="btn" data-act="store">${t('useStore')}</button>
        <a class="btn ghost" href="#/spend/${encodeURIComponent(c.walletToken)}">${t('spendOnline')}</a>
      </div>
      <div class="actions" style="margin-top:8px">
        <button class="btn light" data-act="copy">${t('copy')}</button>
        ${wallet.includes(c.walletToken) ? '' : `<button class="btn light" data-act="save">${t('saveWallet')}</button>`}
        <button class="btn light" data-act="print">${t('printCard')}</button>
      </div>` : ''}
    </div></div>`;
}
function bindCardBlocks(cards) {
  app.querySelectorAll('[data-card]').forEach((el) => {
    const c = cards.find((x) => x.id === el.dataset.card);
    el.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-act]'); if (!b) return;
      if (b.dataset.act === 'pin') { const s = el.querySelector('[data-pin]'); const shown = !s.hidden; s.hidden = shown; el.querySelector('[data-pinmask]').hidden = !shown; b.textContent = shown ? t('show') : t('hide'); }
      if (b.dataset.act === 'copy') { await navigator.clipboard?.writeText(c.code.replace(/-/g, '')).catch(() => {}); toast(t('copied')); }
      if (b.dataset.act === 'save') { if (!wallet.includes(c.walletToken)) { wallet.push(c.walletToken); save('wallet', wallet); } b.remove(); toast(t('saved')); }
      if (b.dataset.act === 'print') window.print();
      if (b.dataset.act === 'store') storeSheet(c);
    });
  });
}
function storeSheet(c) {
  const el = document.createElement('div');
  el.className = 'sheet';
  el.innerHTML = `<div class="sheet-in" role="dialog" aria-modal="true" aria-label="${t('useStore')}">
    <div class="eyebrow center">${t('showAtTill')}</div>
    <div class="center bigbal" style="font-size:40px;margin:12px 0">${money(c.balance)}</div>
    <div class="barcode">${code128SVG(c.code.replace(/-/g, ''))}</div>
    <div class="center" style="font-family:ui-monospace,Menlo,monospace;letter-spacing:.08em;margin-top:10px">${esc(c.code)}</div>
    <button class="btn block" style="margin-top:20px">${t('close')}</button></div>`;
  el.addEventListener('click', (e) => { if (e.target === el || e.target.closest('button')) el.remove(); });
  document.body.append(el);
}

function viewBalance(prefill = '') {
  const html = `<div class="narrow">
    <div class="eyebrow">${t('balance')}</div><h1 style="margin:8px 0 22px">${t('check')}</h1>
    <form id="bal" novalidate>
      <label class="f"><span>${t('codeLbl')}</span><input class="in" name="code" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX-XXXX-XXXX" value="${esc(prefill)}" style="font-family:ui-monospace,Menlo,monospace;letter-spacing:.08em"><div class="hint">${t('codeHint')}</div></label>
      <label class="f"><span>${t('pinLbl')}</span><input class="in" name="pin" inputmode="numeric" maxlength="8" autocomplete="off"><div class="hint">${t('pinHint')}</div></label>
      <div id="berr"></div>
      <button class="btn block">${t('check')}</button>
    </form>
    <div id="result"></div></div>`;
  render(layout(html, 'balance'));
  const form = app.querySelector('#bal');
  form.code.addEventListener('input', (e) => {
    const raw = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 24);
    e.target.value = raw.replace(/(.{4})(?=.)/g, '$1-');
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.querySelector('button'); btn.disabled = true; app.querySelector('#berr').innerHTML = '';
    try {
      const r = await api('/balance', { method: 'POST', body: { code: form.code.value, pin: form.pin.value } });
      showCardDetail(r.card, r.transactions, app.querySelector('#result'));
      app.querySelector('#result').scrollIntoView({ behavior: 'smooth' });
    } catch (err) { app.querySelector('#berr').innerHTML = `<div class="err">${esc(err.message)}</div>`; }
    btn.disabled = false;
  });
}
function showCardDetail(card, txs, target) {
  target.innerHTML = `<div style="margin-top:34px" class="reveal">${cardBlock(card)}</div>
    ${txs?.length ? `<h3 style="margin:30px 0 8px">${t('history')}</h3>${txs.map((x) => `<div class="tx"><div>${t('tx_' + x.type)}<small>${date(x.created_at)} · ${esc(x.channel)}</small></div><div>${x.amount > 0 ? '+' : '−'}${money(Math.abs(x.amount))}</div></div>`).join('')}` : ''}`;
  bindCardBlocks([card]);
}

async function viewWallet() {
  render(layout(`<div class="narrow" style="max-width:var(--max)"><div class="eyebrow">${t('wallet')}</div><h1 style="margin:8px 0 26px">${t('wallet')}</h1><div id="w"><div class="muted">…</div></div></div>`, 'wallet'));
  const w = app.querySelector('#w');
  if (!wallet.length) { w.innerHTML = `<div class="empty">${t('noCards')}<br><br><a class="btn" href="#/balance">${t('balance')}</a></div>`; return; }
  const { cards } = await api('/wallet', { method: 'POST', body: { tokens: wallet } });
  const ok = cards.filter((c) => !c.missing);
  const total = ok.filter((c) => c.status === 'active').reduce((s, c) => s + c.balance, 0);
  w.innerHTML = `<div class="codebox" style="margin:0 0 28px;display:flex;justify-content:space-between;align-items:center"><div><div class="eyebrow">${t('available')}</div><div class="bigbal" style="font-size:40px">${money(total)}</div></div><div class="muted">${ok.length} ${ok.length === 1 ? 'card' : 'cards'}</div></div>
    <div class="wallet">${ok.map((c) => `<a class="wcard" href="#/w/${encodeURIComponent(c.walletToken)}">${art(c.product || { id: c.id, design: {} }, { amount: money(c.balance) })}
      <div class="info"><span>•••• ${esc(c.last4)}</span><span>${c.status === 'active' ? money(c.balance) : `<span class="status ${c.status}">${esc(c.status)}</span>`}</span></div></a>`).join('')}</div>`;
}
async function viewWalletCard(token) {
  render(layout(`<div class="narrow"><a class="link" href="#/wallet">← ${t('wallet')}</a><div id="d"></div><button class="link" id="rm" style="margin-top:26px">${t('removeCard')}</button></div>`, 'wallet'));
  const { cards } = await api('/wallet', { method: 'POST', body: { tokens: [token] } });
  if (cards[0]?.missing) { app.querySelector('#d').innerHTML = `<div class="err">Card not found</div>`; return; }
  showCardDetail(cards[0], null, app.querySelector('#d'));
  app.querySelector('#rm').onclick = () => { wallet = wallet.filter((x) => x !== token); save('wallet', wallet); location.hash = '#/wallet'; };
}

async function viewSpend(token) {
  const { cards } = await api('/wallet', { method: 'POST', body: { tokens: [token] } });
  const c = cards[0];
  if (!c || c.missing) return render(layout(`<div class="narrow"><div class="err">Card not found</div></div>`, 'wallet'));
  const html = `<div class="narrow">
    <div class="eyebrow">${t('checkout')} · demo</div><h1 style="margin:8px 0 10px">${t('spendTitle')}</h1>
    <p class="muted">${t('spendSub')}</p>
    <div class="line" style="grid-template-columns:120px 1fr">${art(c.product || { id: c.id, design: {} }, { showLabel: false })}<div><b>•••• ${esc(c.last4)}</b><div class="meta">${t('available')}: ${money(c.balance)}</div></div></div>
    <form id="sp" style="margin-top:20px"><label class="f"><span>${t('orderAmount')}</span><input class="in" name="amount" inputmode="decimal" value="42,50"></label>
      <div id="serr"></div><button class="btn block">${t('payGift')}</button></form><div id="sres"></div></div>`;
  render(layout(html, 'wallet'));
  const form = app.querySelector('#sp');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const amount = Math.round(parseFloat(form.amount.value.replace(',', '.')) * 100);
    try {
      const r = await api('/redeem', { method: 'POST', body: { walletToken: token, amount, reference: 'Online order (demo)' } });
      form.remove();
      app.querySelector('#sres').innerHTML = `<div class="okmsg">${t('paidGift')}: <b>${money(-r.transaction.amount)}</b></div>
        <div class="summary" style="position:static"><div class="sumrow"><span>${t('orderAmount')}</span><span>${money(amount)}</span></div>
        <div class="sumrow"><span>${t('paidGift')}</span><span>−${money(-r.transaction.amount)}</span></div>
        <div class="sumrow total"><span>${t('stillToPay')}</span><b>${money(r.remainingToPay)}</b></div>
        <div class="sumrow"><span>${t('available')}</span><span>${money(r.card.balance)}</span></div></div>
        <a class="btn block" style="margin-top:18px" href="#/w/${encodeURIComponent(token)}">${t('wallet')}</a>`;
    } catch (err) { app.querySelector('#serr').innerHTML = `<div class="err">${esc(err.message)}</div>`; }
  });
}

/* ------------------------------------------------------------------ router */
function render(html) { app.innerHTML = html; }
async function route() {
  const [path, qs] = (location.hash.slice(1) || '/').split('?');
  const q = new URLSearchParams(qs || '');
  const parts = path.split('/').filter(Boolean);
  window.scrollTo(0, 0);
  try {
    switch (parts[0]) {
      case undefined: return viewHome();
      case 'card': return viewProduct(parts[1]);
      case 'bag': return viewBag();
      case 'order': return await viewOrder(parts[1], q.get('t'));
      case 'balance': return viewBalance(q.get('code') || '');
      case 'wallet': return await viewWallet();
      case 'w': return await viewWalletCard(decodeURIComponent(parts[1]));
      case 'spend': return await viewSpend(decodeURIComponent(parts[1]));
      default: return viewHome();
    }
  } catch (e) { render(layout(`<div class="narrow"><div class="err">${esc(e.message)}</div></div>`, '')); }
}

try {
  const d = await api('');
  Object.assign(S, { tenant: d.tenant, products: d.products, methods: d.paymentMethods, demo: d.demo });
  L = DICT[d.tenant.settings.locale] || DICT.en;
  applyTheme(d.tenant.theme);
  // Live preview from the admin branding editor (same-origin iframe)
  window.addEventListener('message', (e) => {
    if (e.origin !== location.origin || e.data?.type !== 'giftos:theme') return;
    S.tenant.theme = e.data.theme; applyTheme(e.data.theme); route();
  });
  addEventListener('hashchange', route);
  route();
} catch (e) {
  app.innerHTML = `<div class="boot">Store not found</div>`;
}
