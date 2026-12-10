import { cardSVG, eur, esc } from '/shared/cardart.js';

/* ================================================================== core */
const app = document.getElementById('app');
const tip = document.getElementById('tip');
const S = { token: localStorage.getItem('giftos:token'), me: null, tenants: [], tenant: localStorage.getItem('giftos:tenant') || '' };

async function api(path, opts = {}) {
  const sep = path.includes('?') ? '&' : '?';
  const url = `/api/admin${path}${S.tenant && !opts.noTenant ? `${sep}tenant=${S.tenant}` : ''}`;
  const res = await fetch(url, { method: opts.method || 'GET', headers: { 'content-type': 'application/json', authorization: `Bearer ${S.token}` },
    body: opts.body ? JSON.stringify(opts.body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && !path.startsWith('/login')) { logout(); throw new Error(data.error); }
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}
const money = (c) => eur(c || 0);
const moneyK = (c) => { const v = (c || 0) / 100; return Math.abs(v) >= 1e6 ? `€${(v / 1e6).toFixed(1)}M` : Math.abs(v) >= 1e3 ? `€${(v / 1e3).toFixed(v >= 1e5 ? 0 : 1)}k` : `€${Math.round(v)}`; };
const num = (n) => (n || 0).toLocaleString('nl-NL');
const dt = (iso) => iso ? new Date(iso).toLocaleString('nl-NL', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';
const d = (iso) => iso ? new Date(iso).toLocaleDateString('nl-NL', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';
const $ = (sel, root = app) => root.querySelector(sel);
const $$ = (sel, root = app) => [...root.querySelectorAll(sel)];
const isPlatform = () => S.me?.user.role === 'platform_admin';
const isAdmin = () => ['platform_admin', 'tenant_admin'].includes(S.me?.user.role);
const tenantObj = () => (isPlatform() ? S.tenants.find((t) => t.id === S.tenant) : S.tenants[0]);
const allMode = () => isPlatform() && !S.tenant;

function toast(msg) {
  document.querySelector('.toast')?.remove();
  const el = Object.assign(document.createElement('div'), { className: 'toast', textContent: msg });
  document.body.append(el); setTimeout(() => el.remove(), 2600);
}
function modal(title, bodyHtml, onSubmit, submitLabel = 'Save') {
  const el = document.createElement('div');
  el.className = 'modal';
  el.innerHTML = `<form class="box" novalidate><h2>${esc(title)}</h2>${bodyHtml}<div class="merr"></div>
    <div class="btns" style="justify-content:flex-end;margin-top:8px"><button type="button" class="btn" data-x>Cancel</button><button class="btn pri">${esc(submitLabel)}</button></div></form>`;
  document.body.append(el);
  el.querySelector('input,select,textarea')?.focus();
  el.addEventListener('click', (e) => { if (e.target === el || e.target.closest('[data-x]')) el.remove(); });
  el.querySelector('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try { await onSubmit(new FormData(e.target), e.target); el.remove(); }
    catch (err) { el.querySelector('.merr').innerHTML = `<div class="err">${esc(err.message)}</div>`; }
  });
}
const statusPill = (s) => `<span class="pill ${{ active: 'good', paid: 'good', blocked: 'warn', pending: 'info', expired: 'bad', void: 'bad', failed: 'bad', refunded: 'warn' }[s] || ''}">${esc(s)}</span>`;
const sourcePill = (s) => `<span class="pill ${s === 'epay' ? 'info' : ''}">${{ internal: 'Generated', pool: 'Code pool', epay: 'Code provider', bulk: 'Bulk' }[s] || esc(s)}</span>`;
const needTenant = () => `<div class="card"><div class="bd" style="text-align:center;padding:50px"><h2>Select a tenant</h2><p class="muted">This page works on one brand at a time. Choose a tenant in the sidebar.</p></div></div>`;
const download = (name, text, type = 'text/csv') => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); };

/* tooltip layer: any element with data-tip */
document.addEventListener('mouseover', (e) => {
  const el = e.target.closest('[data-tip]'); if (!el) return;
  tip.innerHTML = el.dataset.tip; tip.hidden = false;
});
document.addEventListener('mousemove', (e) => { if (!tip.hidden) placeTip(e.clientX, e.clientY); });
document.addEventListener('mouseout', (e) => { if (e.target.closest('[data-tip]') && !e.relatedTarget?.closest?.('[data-tip]')) tip.hidden = true; });
function placeTip(x, y) {
  const w = tip.offsetWidth, h = tip.offsetHeight;
  tip.style.left = Math.min(innerWidth - w - 8, x + 14) + 'px';
  tip.style.top = Math.max(8, y - h - 12) + 'px';
}

/* ================================================================== auth */
function logout() {
  if (S.token) fetch('/api/admin/logout', { method: 'POST', headers: { authorization: `Bearer ${S.token}` } });
  localStorage.removeItem('giftos:token'); S.token = null; S.me = null; viewLogin();
}
function viewLogin() {
  app.innerHTML = `<div class="login">
    <div class="l"><div class="logo"><i></i>GiftOS</div>
      <div><h1>Gift cards that keep working.</h1><p style="color:#9ca3af;max-width:420px;margin-top:14px">White-label issuing, selling and redemption for every brand — with encrypted codes, an immutable ledger and a dashboard for everyone.</p></div>
      <div style="color:#6b7080;font-size:12px">Back office · v0.1 · <a href="/tour" style="color:#9ca3af">Watch the walkthrough</a></div></div>
    <div class="r"><form id="lf" novalidate>
      <h1 style="margin-bottom:4px">Sign in</h1><p class="muted" style="margin:0 0 22px">Back office for platform and brand teams</p>
      <label class="f"><span>Email</span><input class="in" name="email" type="email" autocomplete="username" required></label>
      <label class="f"><span>Password</span><input class="in" name="password" type="password" autocomplete="current-password" required></label>
      <div id="le"></div><button class="btn pri" style="width:100%;justify-content:center;height:42px">Sign in</button>
      <div class="demo" id="demoacc"><b>Demo accounts</b></div>
    </form></div></div>`;
  const f = $('#lf');
  fetch('/api/demo-info').then((r) => r.json()).then((d) => {
    const L = d.logins, b = (u, p, l) => `<button type="button" data-u="${esc(u)}" data-p="${esc(p)}">${esc(l)}</button>`;
    $('#demoacc').innerHTML = '<b>Demo accounts</b>' + b(...L.platform, 'Platform admin — all brands') +
      L.brand.map(([u, p], i) => b(u, p, `${d.stores[i]?.name || u.split('@')[0]} admin`)).join('') + b(...L.store, `${d.stores[0]?.name || ''} store staff (terminal)`);
    $$('[data-u]').forEach((x) => (x.onclick = () => { f.email.value = x.dataset.u; f.password.value = x.dataset.p; }));
  }).catch(() => {});
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const r = await api('/login', { method: 'POST', body: { email: f.email.value, password: f.password.value }, noTenant: true });
      S.token = r.token; localStorage.setItem('giftos:token', r.token); await boot();
    } catch (err) { $('#le').innerHTML = `<div class="err">${esc(err.message)}</div>`; }
  });
}

/* ================================================================== shell */
const IC = {
  dash: '<path d="M3 13h8V3H3zM13 21h8V11h-8zM3 21h8v-6H3zM13 3v6h8V3z"/>',
  cards: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/>',
  issue: '<path d="M12 5v14M5 12h14"/>',
  orders: '<path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4zM3 6h18M16 10a4 4 0 0 1-8 0"/>',
  term: '<rect x="4" y="2" width="16" height="20" rx="2"/><path d="M8 6h8M8 10h8M8 14h2M14 14h2M8 18h2M14 18h2"/>',
  prod: '<path d="M20 12v10H4V12M2 7h20v5H2zM12 22V7M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7zM12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z"/>',
  pool: '<path d="M4 6h16M4 12h16M4 18h10"/>',
  int: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
  brand: '<circle cx="13.5" cy="6.5" r="2"/><circle cx="17.5" cy="10.5" r="2"/><circle cx="8.5" cy="7.5" r="2"/><circle cx="6.5" cy="12.5" r="2"/><path d="M12 2a10 10 0 0 0 0 20c1 0 2-1 2-2 0-.5-.2-1-.5-1.3-.3-.4-.5-.8-.5-1.3 0-1.1.9-2 2-2h2.4A5.6 5.6 0 0 0 22 10c0-4.4-4.5-8-10-8z"/>',
  ten: '<path d="M3 21h18M5 21V7l7-4 7 4v14M9 9h1M14 9h1M9 13h1M14 13h1M9 17h1M14 17h1"/>',
  team: '<circle cx="9" cy="7" r="4"/><path d="M2 21v-2a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v2M16 3.1a4 4 0 0 1 0 7.8M22 21v-2a4 4 0 0 0-3-3.9"/>',
  audit: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 13h8M8 17h5"/>',
  store: '<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6M15 3h6v6M10 14 21 3"/>',
};
const icon = (k) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${IC[k]}</svg>`;

function shell(active, content) {
  const staff = S.me.user.role === 'tenant_staff';
  const nav = [
    ['Overview'],
    !staff && ['dashboard', 'dash', 'Dashboard'],
    ['cards', 'cards', 'Gift cards'],
    !staff && ['orders', 'orders', 'Orders'],
    ['terminal', 'term', 'Store terminal'],
    !staff && ['Catalogue'],
    !staff && ['issue', 'issue', 'Issue & add value'],
    !staff && ['products', 'prod', 'Card designs'],
    !staff && ['pools', 'pool', 'Code pools'],
    !staff && ['Settings'],
    !staff && ['integrations', 'int', 'Integrations'],
    !staff && ['branding', 'brand', 'Branding'],
    !staff && ['team', 'team', 'Team'],
    !staff && ['audit', 'audit', 'Audit log'],
    isPlatform() && ['tenants', 'ten', 'Tenants'],
  ].filter(Boolean);
  const t = tenantObj();
  return `<div class="shell">
    <aside class="side">
      <div class="logo"><i></i>GiftOS</div>
      <div class="tenant-pick">${isPlatform()
        ? `<select id="tsel" aria-label="Tenant"><option value="">All tenants</option>${S.tenants.map((x) => `<option value="${x.id}" ${x.id === S.tenant ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>`
        : `<div style="color:#fff;padding:6px 6px 0;font-weight:600">${esc(S.tenants[0]?.name || '')}</div>`}</div>
      <nav>${nav.map((n) => n.length === 1 ? `<div class="grp">${n[0]}</div>` : `<a href="#/${n[0]}" class="${active === n[0] ? 'on' : ''}">${icon(n[1])}${n[2]}</a>`).join('')}
        ${t ? `<a href="/s/${t.slug}" target="_blank" rel="noopener">${icon('store')}Open storefront</a>` : ''}</nav>
      <div class="me"><div style="color:#fff">${esc(S.me.user.name)}</div><div>${esc(S.me.user.email)}</div><button id="lo">Sign out</button></div>
    </aside>
    <div class="main">${content}</div></div>`;
}
function page(active, content) {
  app.innerHTML = shell(active, content);
  $('#lo').onclick = logout;
  const sel = $('#tsel');
  if (sel) sel.onchange = () => { S.tenant = sel.value; localStorage.setItem('giftos:tenant', S.tenant); route(); };
}
const head = (title, sub = '', actions = '') => `<div class="pagehead"><div><h1>${title}</h1>${sub ? `<div class="sub">${sub}</div>` : ''}</div><div class="btns">${actions}</div></div>`;

/* ================================================================== charts */
function niceMax(v) { if (v <= 0) return 1; const p = 10 ** Math.floor(Math.log10(v)); return Math.ceil(v / p / (v / p > 5 ? 2 : 1)) * p * (v / p > 5 ? 2 : 1); }

/** Line chart: one y-axis (EUR), ≤3 series, legend + end labels + crosshair tooltip. */
function lineChart(el, rows, defs, { height = 260 } = {}) {
  const W = el.clientWidth || 700, H = height, m = { t: 12, r: 96, b: 26, l: 52 };
  const max = niceMax(Math.max(1, ...rows.flatMap((r) => defs.map((s) => r[s.key]))));
  const iw = W - m.l - m.r, ih = H - m.t - m.b;
  const x = (i) => m.l + (rows.length < 2 ? iw / 2 : (i * iw) / (rows.length - 1));
  const y = (v) => m.t + ih - (v / max) * ih;
  let g = '<g class="grid">';
  for (let k = 0; k <= 4; k++) { const v = (max * k) / 4; g += `<line x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}"/><text class="ax" x="${m.l - 8}" y="${y(v) + 4}" text-anchor="end">${moneyK(v)}</text>`; }
  g += '</g>';
  const step = Math.max(1, Math.ceil(rows.length / 7));
  let xl = '';
  rows.forEach((r, i) => { if (i % step === 0 || i === rows.length - 1 && rows.length - 1 - (Math.floor((rows.length - 1) / step) * step) > step / 2) xl += `<text class="ax" x="${x(i)}" y="${H - 6}" text-anchor="middle">${new Date(r.date).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' })}</text>`; });
  const paths = defs.map((s) => `<path d="${rows.map((r, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(r[s.key]).toFixed(1)}`).join('')}" fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`).join('');
  // end labels, nudged apart so they never collide
  const ends = defs.map((s) => ({ s, yy: y(rows.at(-1)?.[s.key] || 0) })).sort((a, b) => a.yy - b.yy);
  for (let i = 1; i < ends.length; i++) if (ends[i].yy - ends[i - 1].yy < 14) ends[i].yy = ends[i - 1].yy + 14;
  const labels = ends.map(({ s, yy }) => `<circle cx="${x(rows.length - 1)}" cy="${y(rows.at(-1)?.[s.key] || 0)}" r="4" fill="${s.color}" stroke="#fff" stroke-width="2"/><text class="endlbl" x="${W - m.r + 10}" y="${yy + 4}">${esc(s.label)}</text>`).join('');
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" height="${H}">${g}${xl}${paths}${labels}
    <g class="hover" visibility="hidden"><line y1="${m.t}" y2="${m.t + ih}" stroke="#9ca3af" stroke-width="1"/>${defs.map((s) => `<circle r="5" fill="${s.color}" stroke="#fff" stroke-width="2"/>`).join('')}</g>
    <rect x="${m.l}" y="${m.t}" width="${iw}" height="${ih}" fill="transparent" class="hit"/></svg>`;
  const hov = el.querySelector('.hover'), hit = el.querySelector('.hit'), svg = el.querySelector('svg');
  hit.addEventListener('mousemove', (e) => {
    const pt = svg.getBoundingClientRect(); const sx = ((e.clientX - pt.left) / pt.width) * W;
    const i = Math.max(0, Math.min(rows.length - 1, Math.round(((sx - m.l) / iw) * (rows.length - 1))));
    const r = rows[i]; hov.setAttribute('visibility', 'visible');
    hov.querySelector('line').setAttribute('x1', x(i)); hov.querySelector('line').setAttribute('x2', x(i));
    hov.querySelectorAll('circle').forEach((c, k) => { c.setAttribute('cx', x(i)); c.setAttribute('cy', y(r[defs[k].key])); });
    tip.innerHTML = `<div class="tl">${new Date(r.date).toLocaleDateString('nl-NL', { weekday: 'short', day: 'numeric', month: 'long' })}</div>` +
      defs.map((s) => `<div class="tr"><span><i style="background:${s.color}"></i>${esc(s.label)}</span><b>${money(r[s.key])}</b></div>`).join('') +
      (r.orders != null ? `<div class="tr"><span>Orders</span><b>${num(r.orders)}</b></div>` : '');
    tip.hidden = false; placeTip(e.clientX, e.clientY);
  });
  hit.addEventListener('mouseleave', () => { hov.setAttribute('visibility', 'hidden'); tip.hidden = true; });
}
/** Ranked horizontal bars — one series, one color. */
function bars(items, { value, label, fmt = money, sub }) {
  const max = Math.max(1, ...items.map(value));
  if (!items.length) return '<div class="faint">No data in this period</div>';
  return `<div class="bars">${items.map((it) => `<div class="b" data-tip="<div class='tl'>${esc(label(it))}</div><b>${esc(fmt(value(it)))}</b>${sub ? ' · ' + esc(sub(it)) : ''}">
    <span class="name">${esc(label(it))}</span><div class="track"><div class="fill" style="width:${(value(it) / max) * 100}%"></div></div><span class="val">${fmt(value(it))}</span></div>`).join('')}</div>`;
}
const SERIES = ['var(--series-1)', 'var(--series-2)', 'var(--series-3)', 'var(--series-4)', 'var(--series-5)'];
/** Part-to-whole: segmented bar + legend with values (≤5 parts; fixed colour per category). */
function split(items, key, labelMap, colorOrder) {
  const total = items.reduce((s, i) => s + i.value, 0) || 1;
  const col = (k) => SERIES[colorOrder.indexOf(k)] || 'var(--text-3)';
  return `<div class="stackbar">${items.map((i) => `<span style="width:${(i.value / total) * 100}%;background:${col(i[key])}" data-tip="<div class='tl'>${esc(labelMap[i[key]] || i[key])}</div><b>${money(i.value)}</b> · ${Math.round((i.value / total) * 100)}%"></span>`).join('')}</div>
    <div class="legend" style="flex-direction:column;gap:6px">${items.map((i) => `<div style="display:flex;justify-content:space-between"><span><i style="background:${col(i[key])}"></i>${esc(labelMap[i[key]] || i[key])}</span><span class="num">${moneyK(i.value)} · ${Math.round((i.value / total) * 100)}%</span></div>`).join('')}</div>`;
}

/* ================================================================== dashboard */
let range = localStorage.getItem('giftos:range') || '30';
async function viewDashboard() {
  const to = new Date().toISOString().slice(0, 10);
  const from = new Date(Date.now() - (+range - 1) * 864e5).toISOString().slice(0, 10);
  page('dashboard', `${head('Dashboard', `${tenantObj()?.name || 'All tenants'} · gift card sales and redemptions`,
    `<div class="seg" id="rng">${[['7', '7 days'], ['30', '30 days'], ['90', '90 days']].map(([v, l]) => `<button data-r="${v}" class="${range === v ? 'on' : ''}">${l}</button>`).join('')}</div>`)}
    <div id="dash"><div class="faint">Loading…</div></div>`);
  $('#rng').onclick = (e) => { const b = e.target.closest('button'); if (b) { range = b.dataset.r; localStorage.setItem('giftos:range', range); viewDashboard(); } };
  const s = await api(`/stats?from=${from}&to=${to}`);
  const k = s.kpis, p = s.previous;
  const delta = (a, b) => { if (!b) return '<span class="faint">no prior data</span>'; const v = ((a - b) / b) * 100; return `<b class="${v >= 0 ? 'up' : 'down'}">${v >= 0 ? '▲' : '▼'} ${Math.abs(v).toFixed(1)}%</b> vs previous ${range} days`; };
  const chLabels = { mobile: 'Mobile', web: 'Web', b2b: 'Business (B2B)', pos: 'In store (POS)', webshop: 'Webshop', admin: 'Back office' };
  const pmLabels = { ideal: 'iDEAL', applepay: 'Apple Pay', card: 'Credit card', paypal: 'PayPal', bancontact: 'Bancontact', invoice: 'Invoice (B2B)' };
  $('#dash').innerHTML = `
    <div class="kpis">
      <div class="kpi"><div class="l">Gift card sales</div><div class="v">${money(k.revenue)}</div><div class="d">${delta(k.revenue, p.revenue)}</div></div>
      <div class="kpi"><div class="l">Orders</div><div class="v">${num(k.orders)}</div><div class="d">Avg. order ${money(k.aov)} · ${delta(k.orders, p.orders)}</div></div>
      <div class="kpi"><div class="l">Cards issued</div><div class="v">${num(k.cardsIssued)}</div><div class="d">${money(k.valueIssued)} loaded · ${delta(k.cardsIssued, p.cardsIssued)}</div></div>
      <div class="kpi"><div class="l">Redeemed</div><div class="v">${money(k.redeemed)}</div><div class="d">${num(k.redemptions)} transactions · ${delta(k.redeemed, p.redeemed)}</div></div>
      <div class="kpi"><div class="l">Outstanding balance <span class="faint" data-tip="Value on active cards that customers can still spend — a liability on the balance sheet.">ⓘ</span></div><div class="v">${money(s.liability)}</div><div class="d">${num(s.activeCards)} active cards</div></div>
      <div class="kpi"><div class="l">Redemption rate <span class="faint" data-tip="Share of all value ever loaded that has been spent (lifetime).">ⓘ</span></div><div class="v">${(s.redemptionRate * 100).toFixed(1)}%</div><div class="d">Lifetime, all cards</div></div>
      <div class="kpi"><div class="l">Breakage <span class="faint" data-tip="Unspent value left on expired cards.">ⓘ</span></div><div class="v">${money(s.breakage)}</div><div class="d">On expired cards</div></div>
      <div class="kpi"><div class="l">Alerts</div><div class="v">${s.alerts.length}</div><div class="d">${s.alerts.filter((a) => a.level !== 'info').length} need attention</div></div>
    </div>
    <div class="grid g-2-1">
      <div class="card"><div class="hd"><h2>Sales vs. redemptions per day</h2><div class="legend"><span><i class="ln" style="background:var(--series-1)"></i>Sales</span><span><i class="ln" style="background:var(--series-2)"></i>Redeemed</span></div></div>
        <div class="bd"><div class="chart" id="lc"></div>
        <details class="tbl"><summary>View as table</summary><div class="tablewrap" style="max-height:260px;overflow:auto;margin-top:8px"><table class="t"><thead><tr><th>Date</th><th class="r">Orders</th><th class="r">Sales</th><th class="r">Redeemed</th></tr></thead>
          <tbody>${[...s.series].reverse().map((r) => `<tr><td>${d(r.date)}</td><td class="r num">${num(r.orders)}</td><td class="r num">${money(r.sales)}</td><td class="r num">${money(r.redeemed)}</td></tr>`).join('')}</tbody></table></div></details></div></div>
      <div class="card"><div class="hd"><h2>Attention</h2></div><div class="bd">
        ${s.alerts.length ? s.alerts.map((a) => `<div class="alert ${a.level}"><span class="ic">${a.level === 'critical' ? '✕' : a.level === 'warning' ? '!' : 'i'}</span><span>${esc(a.text)}</span></div>`).join('') : '<div class="ok">All good — nothing needs attention.</div>'}
        <h3 style="margin:18px 0 6px">Sales by channel</h3>${split(s.byChannel.map((c) => ({ ...c })), 'channel', chLabels, ['mobile', 'web', 'b2b'])}
        <h3 style="margin:18px 0 6px">Redemptions by channel</h3>${split(s.redeemChannels, 'channel', chLabels, ['pos', 'webshop', 'admin'])}
      </div></div>
    </div>
    <div class="grid g3" style="margin-top:16px">
      <div class="card"><div class="hd"><h2>Value issued by design</h2></div><div class="bd">${bars(s.byProduct, { value: (x) => x.value, label: (x) => x.name, fmt: moneyK, sub: (x) => `${num(x.cards)} cards` })}</div></div>
      <div class="card"><div class="hd"><h2>Popular amounts</h2></div><div class="bd">${bars(s.byDenomination, { value: (x) => x.n, label: (x) => money(x.amount), fmt: num, sub: () => 'cards' })}</div></div>
      <div class="card"><div class="hd"><h2>Payment methods</h2></div><div class="bd">${bars(s.byMethod, { value: (x) => x.value, label: (x) => pmLabels[x.method] || x.method, fmt: moneyK, sub: (x) => `${num(x.n)} orders` })}</div></div>
    </div>
    ${s.tenants ? `<div class="card" style="margin-top:16px"><div class="hd"><h2>Tenants</h2><span class="faint">Last ${range} days</span></div><div class="tablewrap"><table class="t"><thead><tr><th>Brand</th><th class="r">Sales</th><th class="r">Cards issued</th><th class="r">Outstanding balance</th><th></th></tr></thead>
      <tbody>${s.tenants.map((t) => `<tr class="click" data-ten="${t.id}"><td><b>${esc(t.name)}</b> <span class="faint">/s/${esc(t.slug)}</span></td><td class="r num">${money(t.revenue)}</td><td class="r num">${num(t.cards)}</td><td class="r num">${money(t.liability)}</td><td class="r"><a href="/s/${t.slug}" target="_blank">Store ↗</a></td></tr>`).join('')}</tbody></table></div></div>` : ''}
    <div class="card" style="margin-top:16px"><div class="hd"><h2>Latest orders</h2><a href="#/orders">All orders →</a></div><div class="tablewrap"><table class="t">
      <thead><tr><th>Order</th>${!allMode() ? '' : '<th>Brand</th>'}<th>Customer</th><th>Channel</th><th>Payment</th><th>Status</th><th class="r">Total</th><th>Date</th></tr></thead>
      <tbody>${s.recentOrders.map((o) => `<tr class="click" data-o="${o.id}"><td class="mono">${esc(o.number)}</td>${!allMode() ? '' : `<td>${esc(o.tenant)}</td>`}<td>${esc(o.buyer_email)}</td><td>${esc(chLabels[o.channel] || o.channel)}</td><td>${esc(pmLabels[o.payment_method] || o.payment_method || '—')}</td><td>${statusPill(o.status)}</td><td class="r num">${money(o.total)}</td><td>${dt(o.created_at)}</td></tr>`).join('')}</tbody></table></div></div>`;
  lineChart($('#lc'), s.series, [{ key: 'sales', label: 'Sales', color: '#257de0' }, { key: 'redeemed', label: 'Redeemed', color: '#f47230' }]);
  $$('[data-o]').forEach((r) => (r.onclick = () => (location.hash = `#/orders/${r.dataset.o}`)));
  $$('[data-ten]').forEach((r) => (r.onclick = () => { S.tenant = r.dataset.ten; localStorage.setItem('giftos:tenant', S.tenant); route(); }));
}

/* ================================================================== gift cards */
async function viewCards(q = '', status = '', pageNo = 1) {
  page('cards', `${head('Gift cards', 'Search by full code, last 4 characters, email or order number', isAdmin() ? '<a class="btn pri" href="#/issue">+ Issue cards</a>' : '')}
    <form class="filterbar" id="cf"><input class="in" name="q" placeholder="Code, last 4, email, order…" value="${esc(q)}">
      <select class="in" name="status" style="min-width:140px">${['', 'active', 'blocked', 'expired', 'void'].map((s) => `<option value="${s}" ${s === status ? 'selected' : ''}>${s || 'All statuses'}</option>`).join('')}</select>
      <button class="btn">Search</button></form>
    <div class="card" id="ct"><div class="bd faint">Loading…</div></div>`);
  $('#cf').addEventListener('submit', (e) => { e.preventDefault(); viewCards(e.target.q.value, e.target.status.value, 1); });
  $('#cf').status.onchange = () => $('#cf').requestSubmit();
  const r = await api(`/cards?q=${encodeURIComponent(q)}&status=${status}&page=${pageNo}`);
  $('#ct').innerHTML = `<div class="tablewrap"><table class="t"><thead><tr><th>Card</th>${!allMode() ? '' : '<th>Brand</th>'}<th>Design</th><th>Source</th><th>Status</th><th class="r">Balance</th><th class="r">Value</th><th>Order / recipient</th><th>Issued</th><th>Expires</th></tr></thead>
    <tbody>${r.rows.map((c) => `<tr class="click" data-c="${c.id}"><td class="mono">•••• ${esc(c.code_last4)}</td>${!allMode() ? '' : `<td>${esc(c.tenant)}</td>`}<td>${esc(c.product || '—')}</td><td>${sourcePill(c.source)}</td><td>${statusPill(c.status)}</td>
      <td class="r num"><b>${money(c.balance)}</b></td><td class="r num faint">${money(c.initial_value)}</td><td>${c.order_number ? `<span class="mono">${esc(c.order_number)}</span> ` : ''}<span class="faint">${esc(c.recipient_email || c.buyer_email || '')}</span></td><td>${d(c.issued_at)}</td><td>${d(c.expires_at)}</td></tr>`).join('') || `<tr><td colspan="10" class="faint" style="text-align:center;padding:30px">No cards found</td></tr>`}</tbody></table></div>
    <div class="pager"><span>${num(r.total)} cards</span><span class="btns">${pageNo > 1 ? '<button class="btn sm" data-p="-1">← Prev</button>' : ''}<span style="padding:5px">Page ${pageNo} of ${Math.max(1, r.pages)}</span>${pageNo < r.pages ? '<button class="btn sm" data-p="1">Next →</button>' : ''}</span></div>`;
  $$('[data-c]').forEach((tr) => (tr.onclick = () => (location.hash = `#/cards/${tr.dataset.c}`)));
  $$('[data-p]').forEach((b) => (b.onclick = () => viewCards(q, status, pageNo + +b.dataset.p)));
}

async function viewCard(id) {
  page('cards', '<div class="faint">Loading…</div>');
  const { card: c, order, transactions, emails } = await api(`/cards/${id}`);
  const tname = S.tenants.find((t) => t.id === c.tenantId);
  const txLabel = { issue: 'Issued', redeem: 'Redeemed', topup: 'Value added', adjust: 'Adjustment', reversal: 'Reversal', refund: 'Refund', void: 'Voided', expire: 'Expired' };
  page('cards', `${head(`Card •••• ${esc(c.last4)}`, `${esc(c.product?.name || 'Gift card')} · ${tname ? esc(tname.name) + ' · ' : ''}issued ${dt(c.issuedAt)}`, `<a class="btn" href="#/cards">← All cards</a>`)}
    <div class="grid g-2-1">
      <div class="stack">
        <div class="card"><div class="bd" style="display:grid;grid-template-columns:260px 1fr;gap:24px;align-items:center">
          <div class="gcv">${cardSVG(c.product?.design || {}, { brand: tname?.name || '', seed: c.product?.id || c.id, image: c.product?.image, amount: money(c.initialValue) })}</div>
          <div><div class="muted">Available balance</div><div style="font-size:34px;font-weight:700;letter-spacing:-.02em" class="num">${money(c.balance)}</div>
            <div class="muted">of ${money(c.initialValue)} · ${statusPill(c.status)} ${sourcePill(c.source)}</div>
            <div class="mono" style="margin-top:10px" id="code">${esc(c.code)} ${c.hasPin ? '· PIN ••••••' : ''}</div>
            <div class="faint" style="font-size:12px;margin-top:4px">Valid until ${d(c.expiresAt)}${c.externalRef ? ` · Provider ref ${esc(c.externalRef)}` : ''}${c.failedPinAttempts ? ` · <b style="color:var(--bad)">${c.failedPinAttempts} wrong PIN attempts</b>` : ''}</div></div></div></div>
        <div class="card"><div class="hd"><h2>Transactions</h2><span class="faint">Immutable ledger</span></div><div class="tablewrap"><table class="t"><thead><tr><th>Date</th><th>Type</th><th>Channel</th><th>Reference</th><th>By</th><th class="r">Amount</th><th class="r">Balance</th><th></th></tr></thead>
          <tbody>${transactions.map((x) => `<tr><td>${dt(x.created_at)}</td><td>${txLabel[x.type] || x.type}</td><td>${esc(x.channel)}</td><td class="faint">${esc(x.reference || '')}</td><td class="faint">${esc(x.actor || '')}</td>
            <td class="r num" style="color:${x.amount < 0 ? 'var(--text)' : 'var(--good)'}">${x.amount > 0 ? '+' : ''}${money(x.amount)}</td><td class="r num">${money(x.balance_after)}</td>
            <td>${x.type === 'redeem' && isAdmin() && !transactions.some((y) => y.reverses_id === x.id) ? `<button class="btn sm" data-rev="${x.id}">Reverse</button>` : ''}</td></tr>`).join('')}</tbody></table></div></div>
      </div>
      <div class="stack">
        ${isAdmin() ? `<div class="card"><div class="hd"><h2>Actions</h2></div><div class="bd btns">
          <button class="btn pri" data-a="topup">+ Add value</button><button class="btn" data-a="deduct">− Deduct</button>
          ${c.status === 'blocked' ? '<button class="btn" data-a="unblock">Unblock</button>' : c.status === 'active' ? '<button class="btn" data-a="block">Block</button>' : ''}
          <button class="btn" data-a="extend">Extend validity</button><button class="btn" data-a="resend">Resend email</button><button class="btn" data-a="reveal">Reveal code</button>
          ${c.status !== 'void' ? '<button class="btn danger" data-a="void">Void card</button>' : ''}</div></div>` : ''}
        <div class="card"><div class="hd"><h2>Details</h2></div><div class="bd"><table class="t"><tbody>
          <tr><td class="faint">Order</td><td>${order ? `<a href="#/orders/${order.id}" class="mono">${esc(order.number)}</a>` : '—'}</td></tr>
          <tr><td class="faint">Buyer</td><td>${esc(order?.buyer_email || '—')}</td></tr>
          <tr><td class="faint">Recipient</td><td>${esc([c.recipientName, c.recipientEmail].filter(Boolean).join(' · ') || '—')}</td></tr>
          <tr><td class="faint">From</td><td>${esc(c.senderName || '—')}</td></tr>
          <tr><td class="faint">Message</td><td>${esc(c.message || '—')}</td></tr>
          <tr><td class="faint">Delivery</td><td>${c.deliveryDate ? d(c.deliveryDate) : 'Immediately'}</td></tr></tbody></table></div></div>
        <div class="card"><div class="hd"><h2>Emails</h2></div><div class="bd">${emails.map((m) => `<div style="margin-bottom:8px"><b>${esc(m.to_email)}</b><div class="faint" style="font-size:12px">${esc(m.subject)} · ${dt(m.send_at)} · ${esc(m.status)}</div></div>`).join('') || '<span class="faint">None</span>'}</div></div>
      </div></div>`);
  const reload = () => viewCard(id);
  $$('[data-rev]').forEach((b) => (b.onclick = async () => { if (!confirm('Reverse this redemption and return the value to the card?')) return; try { await api('/terminal/reverse', { method: 'POST', body: { transactionId: b.dataset.rev, tenant: c.tenantId } }); toast('Redemption reversed'); reload(); } catch (e) { toast(e.message); } }));
  const A = {
    topup: () => modal('Add value', `<label class="f"><span>Amount (€)</span><input class="in" name="amount" inputmode="decimal" required></label><label class="f"><span>Reason</span><input class="in" name="reason" placeholder="e.g. Goodwill, top-up paid at till" required></label>`,
      async (f) => { await api(`/cards/${id}/value`, { method: 'POST', body: { amount: Math.round(parseFloat(f.get('amount').replace(',', '.')) * 100), reason: f.get('reason') } }); toast('Value added'); reload(); }, 'Add value'),
    deduct: () => modal('Deduct value', `<label class="f"><span>Amount (€)</span><input class="in" name="amount" inputmode="decimal" required></label><label class="f"><span>Reason</span><input class="in" name="reason" required></label>`,
      async (f) => { await api(`/cards/${id}/value`, { method: 'POST', body: { amount: -Math.round(parseFloat(f.get('amount').replace(',', '.')) * 100), reason: f.get('reason') } }); toast('Balance adjusted'); reload(); }, 'Deduct'),
    block: async () => { await api(`/cards/${id}/status`, { method: 'POST', body: { status: 'blocked' } }); toast('Card blocked'); reload(); },
    unblock: async () => { await api(`/cards/${id}/status`, { method: 'POST', body: { status: 'active' } }); toast('Card unblocked'); reload(); },
    void: async () => { if (!confirm('Void this card? The remaining balance is written off. This cannot be undone.')) return; await api(`/cards/${id}/status`, { method: 'POST', body: { status: 'void' } }); reload(); },
    extend: () => modal('Extend validity', `<label class="f"><span>Months</span><input class="in" name="months" type="number" value="12" min="1" max="60"></label>`,
      async (f) => { await api(`/cards/${id}/extend`, { method: 'POST', body: { months: +f.get('months') } }); toast('Validity extended'); reload(); }, 'Extend'),
    resend: () => modal('Resend email', `<label class="f"><span>Send to</span><input class="in" name="email" type="email" value="${esc(c.recipientEmail || order?.buyer_email || '')}"></label>`,
      async (f) => { const r = await api(`/cards/${id}/resend`, { method: 'POST', body: { email: f.get('email') } }); toast(`Queued for ${r.to}`); reload(); }, 'Resend'),
    reveal: async () => { const r = await api(`/cards/${id}/reveal`, { method: 'POST' }); $('#code').innerHTML = `${esc(r.code)}${r.pin ? ` · PIN ${esc(r.pin)}` : ''} <span class="pill warn">logged</span>`; },
  };
  $$('[data-a]').forEach((b) => (b.onclick = () => A[b.dataset.a]().catch?.((e) => toast(e.message))));
}

/* ================================================================== issue */
async function viewIssue() {
  if (!S.tenant && isPlatform()) return page('issue', head('Issue & add value') + needTenant());
  const products = (await api('/products')).filter((p) => p.active);
  page('issue', `${head('Issue cards & add value', 'Create cards with value directly — corporate orders, customer service, promotions, or cards sold at the till')}
    <div class="split"><form class="card" id="isf" novalidate><div class="hd"><h2>New cards</h2></div><div class="bd">
      <label class="f"><span>Design</span><select class="in" name="productId">${products.map((p) => `<option value="${p.id}">${esc(p.name)} — ${p.code_source === 'pool' ? `pool (${p.pool_available} left)` : p.code_source === 'epay' ? 'ePay' : 'generated codes'}</option>`).join('')}</select></label>
      <div class="row"><label class="f"><span>Value per card (€)</span><input class="in" name="amount" inputmode="decimal" value="50"></label>
        <label class="f"><span>Quantity</span><input class="in" name="quantity" type="number" min="1" max="5000" value="10"></label></div>
      <div class="hint" id="tot" style="margin:-6px 0 14px"></div>
      <label class="f"><span>Company (optional)</span><input class="in" name="company" placeholder="e.g. Acme B.V."></label>
      <label class="f"><span>Invoice to (optional)</span><input class="in" name="invoiceTo" type="email" placeholder="finance@company.nl"><div class="hint">Creates a paid B2B order so it shows in sales and reports</div></label>
      <label class="f"><span>Recipient email (optional)</span><input class="in" name="recipientEmail" type="email"></label>
      <label class="f"><span>Reference</span><input class="in" name="reference" placeholder="PO number, campaign, ticket…"></label>
      <div id="iserr"></div><button class="btn pri">Issue cards</button></div></form>
      <div class="card"><div class="hd"><h2>Result</h2><span id="dl"></span></div><div class="bd" id="isres"><span class="faint">Issued codes appear here once. Download them as CSV for the customer — they are stored encrypted and can only be revealed again with an audit entry.</span></div></div></div>`);
  const f = $('#isf');
  const upd = () => { $('#tot').textContent = `Total value: ${money(Math.round(parseFloat(f.amount.value.replace(',', '.')) * 100 * (+f.quantity.value || 0)) || 0)}`; };
  f.addEventListener('input', upd); upd();
  f.addEventListener('submit', async (e) => {
    e.preventDefault(); const btn = f.querySelector('button'); btn.disabled = true; $('#iserr').innerHTML = '';
    try {
      const r = await api('/cards/issue', { method: 'POST', body: { productId: f.productId.value, amount: Math.round(parseFloat(f.amount.value.replace(',', '.')) * 100), quantity: +f.quantity.value,
        company: f.company.value, invoiceTo: f.invoiceTo.value, recipientEmail: f.recipientEmail.value, reference: f.reference.value } });
      const csv = 'code,pin,value,expires\n' + r.cards.map((c) => `${c.code},${c.pin || ''},${(c.value / 100).toFixed(2)},${c.expires}`).join('\n');
      $('#isres').innerHTML = `<div class="ok">${r.issued} cards issued.</div><div class="tablewrap" style="max-height:420px;overflow:auto"><table class="t"><thead><tr><th>Code</th><th>PIN</th><th class="r">Value</th><th>Expires</th></tr></thead><tbody>
        ${r.cards.map((c) => `<tr><td class="mono">${esc(c.code)}</td><td class="mono">${esc(c.pin || '—')}</td><td class="r">${money(c.value)}</td><td>${c.expires}</td></tr>`).join('')}</tbody></table></div>`;
      $('#dl').innerHTML = '<button class="btn sm">Download CSV</button>';
      $('#dl button').onclick = () => download(`cards-${Date.now()}.csv`, csv);
    } catch (err) { $('#iserr').innerHTML = `<div class="err">${esc(err.message)}</div>`; }
    btn.disabled = false;
  });
}


/* ================================================================== import branding from a website */
// A small panel: enter a website, get colours, fonts, logo and copy back. The caller decides what to apply.
function importPanel(el, { url = '', hint, onResult }) {
  el.innerHTML = `<div class="imp"><div class="imp-row"><input class="in" type="url" inputmode="url" placeholder="www.yourbrand.com" value="${esc(url)}" aria-label="Website address">
    <button type="button" class="btn">Import</button></div><div class="hint">${hint}</div><div class="imp-out"></div></div>`;
  const input = $('input', el), btn = $('button', el), out = $('.imp-out', el);
  const go = async () => {
    if (!input.value.trim()) { input.focus(); return; }
    btn.disabled = true; btn.textContent = 'Importing…'; out.innerHTML = '';
    try { const r = await api('/brand-scan', { method: 'POST', body: { url: input.value }, noTenant: true }); input.value = r.url; onResult(r, out); }
    catch (err) { out.innerHTML = `<div class="err">${esc(err.message)}</div>`; }
    btn.disabled = false; btn.textContent = 'Import';
  };
  btn.onclick = go;
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
}
const swatches = (cols) => `<span class="sw">${cols.map((c) => `<i style="background:${esc(c)}" title="${esc(c)}"></i>`).join('')}</span>`;
const readImage = (file, max, cb) => {
  if (!file) return;
  if (file.size > max) { toast(`Image is larger than ${Math.round(max / 1024)} KB`); return; }
  const r = new FileReader(); r.onload = () => cb(r.result); r.readAsDataURL(file);
};

/* ================================================================== products */
const TEMPLATES = [['bloom', 'Blossom'], ['leaves', 'Botanical'], ['waves', 'Waves'], ['gold', 'Gold rings'], ['confetti', 'Confetti'], ['minimal', 'Minimal']];
async function viewProducts() {
  const list = await api('/products');
  page('products', `${head('Card designs', 'Designs, amounts and where each card\'s codes come from', !allMode() && isAdmin() ? '<a class="btn pri" href="#/products/new">+ New design</a>' : '')}
    ${allMode() ? '<div class="alert info"><span class="ic">i</span>Showing all brands. Select a tenant to create a design.</div>' : ''}
    <div class="prod-grid">${list.map((p) => `<a class="card prod" href="#/products/${p.id}"><div style="padding:14px 14px 0"><div class="gcv">${cardSVG(p.design, { brand: S.tenants.find((t) => t.id === p.tenant_id)?.name || '', seed: p.id, image: p.image_data })}</div></div>
      <div class="bd"><div style="display:flex;justify-content:space-between;align-items:center"><b style="color:var(--text)">${esc(p.name)}</b>${p.active ? '<span class="pill good">Live</span>' : '<span class="pill">Hidden</span>'}</div>
      <div class="faint" style="font-size:12.5px;margin-top:4px">${!allMode() ? '' : esc(p.tenant_name) + ' · '}${sourcePill(p.code_source)} ${p.code_source === 'pool' ? `<span class="${p.pool_available < p.low_stock_threshold ? 'pill warn' : 'pill'}">${num(p.pool_available)} codes</span>` : ''} · ${num(p.cards_issued)} sold</div></div></a>`).join('')}</div>`);
}
async function viewProduct(id) {
  if (id === 'new' && allMode()) return page('products', head('New design') + needTenant());
  const p = id === 'new'
    ? { name: '', description: '', category: 'General', design: { template: 'bloom', colors: ['#f7e1e3', '#e8b4bd'], accent: '#c0526a', ink: '#4a2a31', label: '' }, denominations: [1500, 2500, 5000, 7500, 10000], allow_custom: true, min_amount: 500, max_amount: 50000, code_source: 'internal', validity_months: 24, active: true, low_stock_threshold: 50, sort: 0 }
    : (await api('/products', { noTenant: true })).find((x) => x.id === id);
  if (!p) return page('products', '<div class="err">Not found</div>');
  const brandName = S.tenants.find((t) => t.id === (p.tenant_id || S.tenant))?.name || '';
  const ds = p.design;
  page('products', `${head(id === 'new' ? 'New card design' : esc(p.name), 'Changes go live in the storefront immediately', '<a class="btn" href="#/products">← Designs</a>')}
    <form class="split" id="pf" novalidate>
      <div class="stack"><div class="card"><div class="bd"><div class="gcv" id="pv"></div>
        <div class="faint" style="font-size:12px;margin-top:10px">Preview as shown in the store, email and wallet.</div></div></div>
        <div class="card"><div class="hd"><h2>Artwork</h2></div><div class="bd">
          <label class="f"><span>Pattern</span><select class="in" name="template">${TEMPLATES.map(([k, l]) => `<option value="${k}" ${ds.template === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
          <div class="colors"><label><input type="color" name="c1" value="${ds.colors?.[0] || '#ffffff'}">Background 1</label><label><input type="color" name="c2" value="${ds.colors?.[1] || '#eeeeee'}">Background 2</label>
            <label><input type="color" name="accent" value="${ds.accent || '#888888'}">Accent</label><label><input type="color" name="ink" value="${ds.ink || '#111111'}">Text</label></div>
          <label class="f" style="margin-top:14px"><span>Text on card</span><input class="in" name="label" value="${esc(ds.label || '')}"></label>
          <label class="check" id="slw" hidden><input type="checkbox" name="showLogo" ${ds.showLogo ? 'checked' : ''}> Show the store logo on the card</label>
          <label class="f" style="margin-top:6px"><span>Or upload artwork (PNG/JPG, max 1 MB)</span><input type="file" name="img" accept="image/png,image/jpeg,image/webp"></label>
          <button type="button" class="btn sm" id="rmimg" ${p.image_data ? '' : 'hidden'}>Remove uploaded artwork</button>
        </div></div>
        <div class="card"><div class="hd"><h2>Start from your brand</h2></div><div class="bd">
          <div class="btns" style="margin:0 0 14px"><button type="button" class="btn sm" id="usestore">Use store colours</button></div>
          <div id="dimp"></div></div></div></div>
      <div class="stack"><div class="card"><div class="hd"><h2>Product</h2></div><div class="bd">
        <div class="row"><label class="f"><span>Name</span><input class="in" name="name" value="${esc(p.name)}" required></label><label class="f"><span>Category</span><input class="in" name="category" value="${esc(p.category)}"></label></div>
        <label class="f"><span>Description</span><input class="in" name="description" value="${esc(p.description)}"></label>
        <label class="f"><span>Fixed amounts (€, comma separated)</span><input class="in" name="denoms" value="${p.denominations.map((x) => x / 100).join(', ')}"></label>
        <label class="check"><input type="checkbox" name="allow_custom" ${p.allow_custom ? 'checked' : ''}> Allow a custom amount</label>
        <div class="row"><label class="f"><span>Min (€)</span><input class="in" name="min" value="${p.min_amount / 100}"></label><label class="f"><span>Max (€)</span><input class="in" name="max" value="${p.max_amount / 100}"></label>
          <label class="f"><span>Valid for (months)</span><input class="in" type="number" name="validity_months" value="${p.validity_months}"></label></div>
        <label class="check"><input type="checkbox" name="active" ${p.active ? 'checked' : ''}> Visible in the storefront</label></div></div>
        <div class="card"><div class="hd"><h2>Where do codes come from?</h2></div><div class="bd">
          <div class="radio-cards">
            <label><input type="radio" name="code_source" value="internal" ${p.code_source === 'internal' ? 'checked' : ''}><b>Generate</b>Secure codes are created by the platform at purchase.</label>
            <label><input type="radio" name="code_source" value="pool" ${p.code_source === 'pool' ? 'checked' : ''}><b>Code pool</b>Use codes you upload (CSV from your supplier or POS).</label>
            <label><input type="radio" name="code_source" value="epay" ${p.code_source === 'epay' ? 'checked' : ''}><b>Code provider</b>Buy an activated code from a code provider at the moment of sale.</label></div>
          <div id="srcx" style="margin-top:14px"></div></div></div>
        <div id="perr"></div><div class="btns"><button class="btn pri">Save design</button></div></div>
    </form>`);
  const f = $('#pf');
  let image = p.image_data || null;
  const tenantObj = (await api('/tenants', { noTenant: true })).find((x) => x.id === (p.tenant_id || S.tenant)) || { theme: {} };
  const tlogo = tenantObj.theme?.logo || null;
  if (tlogo) $('#slw').hidden = false;
  const design = () => ({ template: f.template.value, colors: [f.c1.value, f.c2.value], accent: f.accent.value, ink: f.ink.value, label: f.label.value, showLogo: !!f.showLogo.checked });
  const preview = () => { $('#pv').innerHTML = cardSVG(design(), { brand: brandName, logo: tlogo, seed: p.id || 'new', image, amount: '€ 50' }); $('#rmimg').hidden = !image; };
  const setArt = (a) => { f.c1.value = a.colors[0]; f.c2.value = a.colors[1]; f.accent.value = a.accent; f.ink.value = a.ink; preview(); };
  $('#usestore').onclick = () => {
    const c = tenantObj.theme?.colors || {}; if (!c.primary) { toast('This store has no colours yet'); return; }
    const pr = c.primary, ac = c.accent && c.accent !== pr ? c.accent : (c.primaryText || '#ffffff');
    setArt({ colors: [pr, pr], accent: ac, ink: c.primaryText || '#ffffff' }); toast('Store colours applied');
  };
  importPanel($('#dimp'), { url: tenantObj.theme?.sourceUrl || '', hint: 'Enter your website: we pick up your brand colours and main image so you can build a card from them.',
    onResult: (r, out) => {
      out.innerHTML = `<div class="imp-res"><div class="faint" style="font-size:12.5px;margin-bottom:8px">Found on ${esc(new URL(r.url).hostname)} ${swatches(r.palette)}</div>
        <div class="btns" style="margin:0"><button type="button" class="btn sm" data-a="bold">Bold brand colours</button><button type="button" class="btn sm" data-a="light">Light tint</button>
        ${r.heroImage ? '<button type="button" class="btn sm" data-a="img">Use website image as artwork</button>' : ''}</div>
        ${r.heroImage ? `<img class="imp-hero" src="${esc(r.heroImage)}" alt="">` : ''}</div>`;
      $$('[data-a]', out).forEach((b) => (b.onclick = () => {
        if (b.dataset.a === 'img') { image = r.heroImage; preview(); toast('Artwork set — you can still change the text and colours'); }
        else { image = null; setArt(r.card[b.dataset.a]); }
      }));
      image = null; setArt(r.card.bold);
    } });
  const srcx = () => {
    const v = f.code_source.value;
    $('#srcx').innerHTML = v === 'epay' ? `<div class="row"><label class="f"><span>Provider product code (EAN)</span><input class="in" name="epay_product_id" value="${esc(p.epay_product_id || '')}"></label></div><div class="hint">Configure the ePay connection under ePay &amp; API.</div>`
      : v === 'pool' ? `<label class="f"><span>Low-stock alert below</span><input class="in" type="number" name="low_stock_threshold" value="${p.low_stock_threshold}"></label><div class="hint">Upload codes under Code pools.</div>` : '';
  };
  f.addEventListener('input', preview); f.addEventListener('change', (e) => { if (e.target.name === 'code_source') srcx(); });
  f.img.addEventListener('change', () => readImage(f.img.files[0], 1024 * 1024, (d) => { image = d; preview(); }));
  $('#rmimg')?.addEventListener('click', () => { image = null; preview(); });
  preview(); srcx();
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const toC = (v) => Math.round(parseFloat(String(v).replace(',', '.')) * 100);
    const body = { name: f.name.value, category: f.category.value, description: f.description.value, design: design(), image_data: image,
      denominations: f.denoms.value.split(/[,;\s]+/).filter(Boolean).map(toC), allow_custom: f.allow_custom.checked, min_amount: toC(f.min.value), max_amount: toC(f.max.value),
      validity_months: +f.validity_months.value, active: f.active.checked, code_source: f.code_source.value,
      epay_product_id: f.epay_product_id?.value ?? p.epay_product_id, low_stock_threshold: +(f.low_stock_threshold?.value ?? p.low_stock_threshold) };
    try {
      const r = id === 'new' ? await api('/products', { method: 'POST', body }) : await api(`/products/${id}`, { method: 'PATCH', body, noTenant: true });
      toast('Design saved'); location.hash = `#/products/${r.id}`; if (id !== 'new') viewProduct(r.id);
    } catch (err) { $('#perr').innerHTML = `<div class="err">${esc(err.message)}</div>`; }
  });
}

/* ================================================================== code pools */
async function viewPools() {
  const r = await api('/pools');
  const pools = r.products.filter((p) => p.code_source === 'pool' || p.available || p.assigned);
  page('pools', `${head('Code pools', 'Upload codes from a supplier, an existing system or physical card stock. Codes are encrypted on upload; duplicates are rejected.')}
    <div class="grid g-2-1"><div class="stack">
      <div class="card"><div class="hd"><h2>Stock</h2></div><div class="tablewrap"><table class="t"><thead><tr><th>Design</th>${!allMode() ? '' : '<th>Brand</th>'}<th>Source</th><th class="r">Available</th><th class="r">Used</th><th>Stock level</th></tr></thead>
        <tbody>${pools.map((p) => { const low = p.available < p.low_stock_threshold; return `<tr><td><b>${esc(p.name)}</b></td>${!allMode() ? '' : `<td>${esc(p.tenant)}</td>`}<td>${sourcePill(p.code_source)}</td><td class="r num">${num(p.available)}</td><td class="r num">${num(p.assigned)}</td>
          <td>${p.code_source === 'pool' ? (p.available === 0 ? '<span class="pill bad">✕ Empty</span>' : low ? `<span class="pill warn">! Low — below ${p.low_stock_threshold}</span>` : '<span class="pill good">✓ OK</span>') : '<span class="faint">not used</span>'}</td></tr>`; }).join('') || '<tr><td colspan="6" class="faint" style="padding:24px;text-align:center">No designs use a code pool yet</td></tr>'}</tbody></table></div></div>
      <div class="card"><div class="hd"><h2>Upload history</h2></div><div class="tablewrap"><table class="t"><thead><tr><th>Date</th><th>Design</th><th>File</th><th class="r">Added</th><th class="r">Duplicates</th><th>By</th></tr></thead>
        <tbody>${r.batches.map((b) => `<tr><td>${dt(b.created_at)}</td><td>${esc(b.product)}</td><td class="mono">${esc(b.filename || '')}</td><td class="r num">${num(b.count)}</td><td class="r num">${num(b.duplicates)}</td><td class="faint">${esc(b.created_by || '')}</td></tr>`).join('') || '<tr><td colspan="6" class="faint" style="padding:24px;text-align:center">No uploads yet</td></tr>'}</tbody></table></div></div></div>
      <form class="card" id="uf" novalidate><div class="hd"><h2>Upload codes</h2><button type="button" class="btn sm" id="sample">Sample CSV</button></div><div class="bd">
        ${allMode() ? needTenant() : `
        <label class="f"><span>Design</span><select class="in" name="productId">${r.products.map((p) => `<option value="${p.id}" ${p.code_source === 'pool' ? 'selected' : ''}>${esc(p.name)}${p.code_source !== 'pool' ? ' (switch to pool to use)' : ''}</option>`).join('')}</select></label>
        <label class="f"><span>CSV file</span><input type="file" name="file" accept=".csv,.txt" required><div class="hint">Columns: <span class="mono">code[,pin][,value]</span> — header row optional, comma or semicolon. Max 100,000 per file.</div></label>
        <div id="prev"></div><div id="uerr"></div><button class="btn pri" disabled>Upload</button>`}</div></form></div>`);
  $('#sample').onclick = () => download('codes-sample.csv', 'code,pin,value\nGM7K-2Q9X-HT4P-8MZR,482913,50.00\nGM3V-9PLX-2KQD-7NBW,119384,50.00\n');
  const f = $('#uf'); if (!f.file) return;
  let csv = '', filename = '';
  f.file.onchange = () => {
    const file = f.file.files[0]; if (!file) return;
    filename = file.name;
    file.text().then((txt) => {
      csv = txt; const lines = txt.split(/\r?\n/).filter((l) => l.trim());
      $('#prev').innerHTML = `<div class="ok">${num(lines.length)} lines found in ${esc(file.name)}</div><pre class="code">${esc(lines.slice(0, 5).join('\n'))}${lines.length > 5 ? '\n…' : ''}</pre>`;
      f.querySelector('button.pri').disabled = false;
    });
  };
  f.addEventListener('submit', async (e) => {
    e.preventDefault(); $('#uerr').innerHTML = '';
    try {
      const res = await api('/pools/upload', { method: 'POST', body: { productId: f.productId.value, csv, filename } });
      toast(`${res.added} codes added`);
      await viewPools();
      $('#uf .bd').insertAdjacentHTML('afterbegin', `<div class="ok">${num(res.added)} codes added · ${num(res.duplicates)} duplicates skipped${res.invalidCount ? ` · ${res.invalidCount} invalid lines (${res.invalid.join(', ')})` : ''}</div>`);
    } catch (err) { $('#uerr').innerHTML = `<div class="err">${esc(err.message)}</div>`; }
  });
}

/* ================================================================== orders */
async function viewOrders(q = '', status = '', pageNo = 1) {
  page('orders', `${head('Orders')}
    <form class="filterbar" id="of"><input class="in" name="q" placeholder="Order number, email, name…" value="${esc(q)}">
      <select class="in" name="status" style="min-width:140px">${['', 'paid', 'pending', 'failed', 'refunded'].map((s) => `<option value="${s}" ${s === status ? 'selected' : ''}>${s || 'All statuses'}</option>`).join('')}</select><button class="btn">Search</button></form>
    <div class="card" id="ot"><div class="bd faint">Loading…</div></div>`);
  $('#of').addEventListener('submit', (e) => { e.preventDefault(); viewOrders(e.target.q.value, e.target.status.value, 1); });
  $('#of').status.onchange = () => $('#of').requestSubmit();
  const r = await api(`/orders?q=${encodeURIComponent(q)}&status=${status}&page=${pageNo}`);
  $('#ot').innerHTML = `<div class="tablewrap"><table class="t"><thead><tr><th>Order</th>${!allMode() ? '' : '<th>Brand</th>'}<th>Customer</th><th>Channel</th><th>Payment</th><th>Status</th><th class="r">Cards</th><th class="r">Total</th><th>Date</th></tr></thead>
    <tbody>${r.rows.map((o) => `<tr class="click" data-o="${o.id}"><td class="mono">${esc(o.number)}</td>${!allMode() ? '' : `<td>${esc(o.tenant)}</td>`}<td>${esc(o.buyer_email)}</td><td>${esc(o.channel)}</td><td>${esc(o.payment_method || '—')}</td><td>${statusPill(o.status)}</td><td class="r num">${o.cards}</td><td class="r num">${money(o.total)}</td><td>${dt(o.created_at)}</td></tr>`).join('')}</tbody></table></div>
    <div class="pager"><span>${num(r.total)} orders</span><span class="btns">${pageNo > 1 ? '<button class="btn sm" data-p="-1">← Prev</button>' : ''}<span style="padding:5px">Page ${pageNo} of ${Math.max(1, r.pages)}</span>${pageNo < r.pages ? '<button class="btn sm" data-p="1">Next →</button>' : ''}</span></div>`;
  $$('[data-o]').forEach((tr) => (tr.onclick = () => (location.hash = `#/orders/${tr.dataset.o}`)));
  $$('[data-p]').forEach((b) => (b.onclick = () => viewOrders(q, status, pageNo + +b.dataset.p)));
}
async function viewOrder(id) {
  const { order: o, cards } = await api(`/orders/${id}`, { noTenant: true });
  page('orders', `${head(`Order ${esc(o.number)}`, `${dt(o.created_at)} · ${esc(o.buyer_email)}`, `<a class="btn" href="#/orders">← Orders</a>
      ${isAdmin() && o.status === 'paid' && !cards.length ? '<button class="btn" id="ful">Retry fulfilment</button>' : ''}${isAdmin() && o.status === 'paid' ? '<button class="btn danger" id="ref">Refund & void cards</button>' : ''}`)}
    <div class="grid g-2-1"><div class="card"><div class="hd"><h2>Cards</h2></div><div class="tablewrap"><table class="t"><thead><tr><th>Card</th><th>Design</th><th>Status</th><th class="r">Balance</th><th class="r">Value</th><th>Recipient</th></tr></thead>
      <tbody>${cards.map((c) => `<tr class="click" data-c="${c.id}"><td class="mono">${esc(c.code)}</td><td>${esc(c.product?.name || '')}</td><td>${statusPill(c.status)}</td><td class="r num">${money(c.balance)}</td><td class="r num">${money(c.initialValue)}</td><td>${esc(c.recipientName || '')}</td></tr>`).join('') || '<tr><td colspan="6" class="faint" style="padding:20px;text-align:center">No cards issued for this order</td></tr>'}</tbody></table></div></div>
    <div class="card"><div class="hd"><h2>Summary</h2>${statusPill(o.status)}</div><div class="bd"><table class="t"><tbody>
      <tr><td class="faint">Total</td><td class="r"><b>${money(o.total)}</b></td></tr><tr><td class="faint">Channel</td><td class="r">${esc(o.channel)}</td></tr>
      <tr><td class="faint">Payment</td><td class="r">${esc(o.payment_method || '—')} · ${esc({ globadyme: 'Payment provider', mock: 'Test PSP' }[o.payment_provider] || o.payment_provider || '')}</td></tr><tr><td class="faint">PSP reference</td><td class="r mono">${esc(o.payment_ref || '—')}</td></tr>
      <tr><td class="faint">Paid at</td><td class="r">${dt(o.paid_at)}</td></tr></tbody></table>
      <h3 style="margin:16px 0 6px">Items</h3>${o.items.map((i) => `<div style="display:flex;justify-content:space-between;font-size:13px;padding:3px 0"><span>${i.qty} × ${esc(i.productName)}</span><span>${money(i.amount * i.qty)}</span></div>`).join('')}</div></div></div>`);
  $$('[data-c]').forEach((tr) => (tr.onclick = () => (location.hash = `#/cards/${tr.dataset.c}`)));
  $('#ref')?.addEventListener('click', async () => { if (!confirm('Refund this order? All its cards are voided. Process the money refund in your PSP.')) return; try { await api(`/orders/${id}/refund`, { method: 'POST', noTenant: true }); toast('Order refunded'); viewOrder(id); } catch (e) { toast(e.message); } });
  $('#ful')?.addEventListener('click', async () => { try { await api(`/orders/${id}/fulfil`, { method: 'POST', noTenant: true }); viewOrder(id); } catch (e) { toast(e.message); } });
}

/* ================================================================== terminal */
function viewTerminal() {
  if (!S.tenant && isPlatform()) return page('terminal', head('Store terminal') + needTenant());
  page('terminal', `${head('Store terminal', 'Scan or type a gift card at the till. Works in any browser — tablet, POS screen or phone.')}
    <div class="term"><div class="card"><div class="bd">
      <form id="tl"><label class="f"><span>Gift card</span><input class="in scan" name="code" placeholder="Scan barcode or type code" autocomplete="off" autofocus></label><button class="btn pri">Look up</button></form>
      <div id="tcard" style="margin-top:18px"></div></div></div>
      <div class="card"><div class="bd" id="tpay"><div class="faint">Look up a card to redeem.</div></div></div></div>`);
  const f = $('#tl');
  let card = null;
  f.code.addEventListener('input', () => { f.code.value = f.code.value.toUpperCase().replace(/[^A-Z0-9-]/g, ''); });
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const r = await api('/terminal/lookup', { method: 'POST', body: { code: f.code.value } });
      card = r.card;
      $('#tcard').innerHTML = `<div style="display:grid;grid-template-columns:150px 1fr;gap:16px;align-items:center"><div class="gcv">${cardSVG(card.product?.design || {}, { brand: tenantObj()?.name || S.tenants[0]?.name, seed: card.product?.id, image: card.product?.image })}</div>
        <div><div class="muted">Balance</div><div class="big">${money(card.balance)}</div><div>${statusPill(card.status)} <span class="faint">until ${d(card.expiresAt)}</span></div></div></div>`;
      payPanel();
    } catch (err) { $('#tcard').innerHTML = `<div class="err">${esc(err.message)}</div>`; $('#tpay').innerHTML = '<div class="faint">Look up a card to redeem.</div>'; }
  });
  function payPanel() {
    let entry = '';
    const show = () => { $('#amt').textContent = money(+entry || 0); };
    $('#tpay').innerHTML = `<div class="muted">Amount to pay with gift card</div><div class="big" id="amt">€ 0,00</div>
      <div class="keypad">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 'C', 0, '⌫'].map((k) => `<button type="button" data-k="${k}">${k}</button>`).join('')}</div>
      <div class="btns" style="margin-top:12px"><button class="btn" data-full>Use full balance</button></div>
      <label class="check" style="margin-top:12px"><input type="checkbox" id="partial" checked> If balance is too low, take what is available</label>
      <div id="terr"></div><button class="btn pri" id="go" style="width:100%;height:48px;justify-content:center;font-size:15px">Redeem</button><div id="rcpt" style="margin-top:14px"></div>`;
    $('#tpay').querySelector('.keypad').onclick = (e) => { const k = e.target.dataset.k; if (k == null) return; entry = k === 'C' ? '' : k === '⌫' ? entry.slice(0, -1) : (entry + k).slice(0, 7); show(); };
    $('[data-full]').onclick = () => { entry = String(card.balance); show(); };
    $('#go').onclick = async () => {
      const amount = +entry; if (!amount) return;
      try {
        const r = await api('/terminal/redeem', { method: 'POST', body: { code: f.code.value, amount, allowPartial: $('#partial').checked, idempotencyKey: `pos-${Date.now()}-${Math.random().toString(36).slice(2)}` } });
        const taken = -r.transaction.amount;
        $('#rcpt').innerHTML = `<div class="receipt">${esc(tenantObj()?.name || S.tenants[0]?.name || '')} — GIFT CARD
${new Date().toLocaleString('nl-NL')}
Card        •••• ${esc(r.card.last4)}
Redeemed    ${money(taken)}
${r.remainingToPay ? `STILL TO PAY ${money(r.remainingToPay)}\n` : ''}New balance ${money(r.card.balance)}
Ref         ${esc(r.transaction.id)}</div><button class="btn sm" id="void" style="margin-top:8px">Void this transaction</button>`;
        $('#tcard .big').textContent = money(r.card.balance); entry = ''; show();
        $('#void').onclick = async () => { await api('/terminal/reverse', { method: 'POST', body: { transactionId: r.transaction.id } }); toast('Transaction voided'); f.requestSubmit(); };
      } catch (err) { $('#terr').innerHTML = `<div class="err">${esc(err.message)}</div>`; }
    };
  }
}

/* ================================================================== integrations */
async function viewIntegrations() {
  if (!S.tenant && isPlatform()) return page('integrations', head('Integrations') + needTenant());
  const r = await api('/integrations');
  const e = r.epay;
  const origin = location.origin;
  page('integrations', `${head('Integrations', 'Code supply from a code provider, merchant API for tills and webshops, and outgoing email')}
    <div class="grid g2"><form class="card" id="ef" novalidate><div class="hd"><h2>Code provider connection</h2><span>${e.mode === 'mock' ? '<span class="pill info">Simulation</span>' : `<span class="pill warn">${esc(e.mode)}</span>`} ${e.breaker.open ? '<span class="pill bad">Circuit open</span>' : ''}</span></div><div class="bd">
      <p class="muted" style="margin-top:0">Designs with code source <b>Code provider</b> buy an activated code from the code provider at the moment of sale. The connection is prepared end-to-end (retries, auto-reversal on timeout, circuit breaker, logging); <b>simulation</b> mode is active until provider credentials are provided.</p>
      <label class="check"><input type="checkbox" name="enabled" ${e.enabled ? 'checked' : ''}> Enabled</label>
      <div class="row"><label class="f"><span>Mode</span><select class="in" name="mode">${['mock', 'sandbox', 'live'].map((m) => `<option value="${m}" ${e.mode === m ? 'selected' : ''}>${{ mock: 'Simulation', sandbox: 'Provider test', live: 'Production' }[m]}</option>`).join('')}</select></label>
        <label class="f"><span>Endpoint</span><input class="in" name="endpoint" value="${esc(e.endpoint || '')}"></label></div>
      <div class="row"><label class="f"><span>Terminal ID</span><input class="in" name="terminalId" value="${esc(e.terminalId || '')}"></label><label class="f"><span>Retailer ID</span><input class="in" name="retailerId" value="${esc(e.retailerId || '')}"></label></div>
      <div class="row"><label class="f"><span>Username</span><input class="in" name="username" value="${esc(e.username || '')}" autocomplete="off"></label><label class="f"><span>Password</span><input class="in" name="password" type="password" placeholder="${e.hasPassword ? '•••••••• (stored encrypted)' : ''}" autocomplete="new-password"></label></div>
      <div class="row"><label class="f"><span>Timeout (ms)</span><input class="in" name="timeoutMs" type="number" value="${e.timeoutMs || 8000}"></label><label class="f"><span>Retries</span><input class="in" name="maxRetries" type="number" value="${e.maxRetries ?? 2}"></label>
        <label class="f"><span>Simulated failure rate</span><input class="in" name="mockFailureRate" type="number" step="0.05" min="0" max="1" value="${e.mockFailureRate || 0}"></label></div>
      <div id="eres"></div>
      <div class="btns"><button class="btn pri">Save</button><button type="button" class="btn" id="etest">Test connection</button></div>
      <div class="faint" style="font-size:12px;margin-top:10px">Last test: ${e.lastTestAt ? `${dt(e.lastTestAt)} — ${esc(e.lastTestStatus)}` : 'never'} · Provider products: ${r.epayProducts.map((p) => `${esc(p.name)} (${esc(p.epay_product_id)})`).join(', ') || 'none'}</div></div></form>
    <div class="card"><div class="hd"><h2>Merchant API keys</h2><button class="btn sm" id="newkey">+ New key</button></div><div class="bd">
      <p class="muted" style="margin-top:0">For store tills (POS), the webshop checkout and partners. Keys are shown once and stored hashed.</p>
      <div id="keyshow"></div>
      <table class="t"><tbody>${r.apiKeys.map((k) => `<tr><td><b>${esc(k.name)}</b><div class="mono faint">${esc(k.prefix)}…</div></td><td class="faint" style="font-size:12px">${JSON.parse(k.scopes).join(', ')}<br>used ${k.last_used_at ? dt(k.last_used_at) : 'never'}</td>
        <td class="r">${k.revoked_at ? '<span class="pill bad">revoked</span>' : `<button class="btn sm danger" data-rk="${k.id}">Revoke</button>`}</td></tr>`).join('') || '<tr><td class="faint">No keys yet</td></tr>'}</tbody></table>
      <h3 style="margin:16px 0 6px">Example: redeem at checkout</h3>
<pre class="code">curl -X POST ${origin}/api/v1/redemptions \\
  -H "X-Api-Key: gk_live_…" \\
  -H "Idempotency-Key: order-10023" \\
  -H "Content-Type: application/json" \\
  -d '{"code":"XXXX-XXXX-XXXX-XXXX","pin":"123456",
       "amount":4250,"allowPartial":true,"reference":"order-10023"}'</pre>
      <div class="faint" style="font-size:12px">Also: <span class="mono">POST /api/v1/balance</span>, <span class="mono">POST /api/v1/redemptions/:id/reverse</span>, <span class="mono">POST /api/v1/cards</span> (activate at till). See <a href="/docs" target="_blank">API docs</a>.</div></div></div></div>
    <div class="grid g2" style="margin-top:16px">
      <div class="card"><div class="hd"><h2>Code provider call log</h2></div><div class="tablewrap"><table class="t"><thead><tr><th>Time</th><th>Operation</th><th>Reference</th><th>Status</th><th class="r">ms</th></tr></thead>
        <tbody>${r.log.map((l) => `<tr data-tip="<div class='tl'>Response</div>${esc(esc(l.response || ''))}"><td>${dt(l.created_at)}</td><td class="mono">${esc(l.operation)}</td><td class="mono faint">${esc(l.reference || '')}</td><td><span class="pill ${l.status === 'ok' ? 'good' : 'bad'}">${esc(l.status)}</span></td><td class="r">${l.duration_ms ?? ''}</td></tr>`).join('') || '<tr><td colspan="5" class="faint" style="padding:20px;text-align:center">No calls yet — run a connection test</td></tr>'}</tbody></table></div></div>
      <div class="card"><div class="hd"><h2>Email outbox</h2><span class="faint">Delivery queue (connect an ESP to send)</span></div><div class="tablewrap"><table class="t"><thead><tr><th>To</th><th>Subject</th><th>Send at</th><th>Status</th></tr></thead>
        <tbody>${r.outbox.map((m) => `<tr><td>${esc(m.to_email)}</td><td>${esc(m.subject)}</td><td>${dt(m.send_at)}</td><td>${esc(m.status)}</td></tr>`).join('') || '<tr><td colspan="4" class="faint" style="padding:20px;text-align:center">Empty</td></tr>'}</tbody></table></div></div></div>`);
  const f = $('#ef');
  f.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    try {
      await api('/integrations/epay', { method: 'PUT', body: { enabled: f.enabled.checked, mode: f.mode.value, endpoint: f.endpoint.value, terminalId: f.terminalId.value, retailerId: f.retailerId.value,
        username: f.username.value, password: f.password.value || undefined, timeoutMs: +f.timeoutMs.value, maxRetries: +f.maxRetries.value, mockFailureRate: +f.mockFailureRate.value } });
      toast('Code provider settings saved'); viewIntegrations();
    } catch (err) { $('#eres').innerHTML = `<div class="err">${esc(err.message)}</div>`; }
  });
  $('#etest').onclick = async () => {
    $('#eres').innerHTML = '<div class="faint">Testing…</div>';
    const t = await api('/integrations/epay/test', { method: 'POST' });
    await viewIntegrations();
    $('#eres').innerHTML = t.status === 'ok' ? `<div class="ok">Connected — terminal ${esc(t.result.terminalId)}</div>` : `<div class="err">${esc(t.status)}</div>`;
  };
  $('#newkey').onclick = () => modal('New API key', `<label class="f"><span>Name</span><input class="in" name="name" placeholder="e.g. Webshop checkout" required></label>
    <div class="f"><span style="font-size:12.5px;font-weight:550">Scopes</span>${['balance', 'redeem', 'refund', 'issue', 'pinless'].map((s) => `<label class="check" style="margin:6px 0"><input type="checkbox" name="scopes" value="${s}" ${['balance', 'redeem', 'refund'].includes(s) ? 'checked' : ''}> ${s}${s === 'pinless' ? ' <span class="faint">(in-store scanning without PIN)</span>' : ''}</label>`).join('')}</div>`,
  async (fd) => {
    const r2 = await api('/apikeys', { method: 'POST', body: { name: fd.get('name'), scopes: fd.getAll('scopes') } });
    await viewIntegrations();
    $('#keyshow').innerHTML = `<div class="ok">Copy this key now — it will not be shown again:<div class="mono" style="word-break:break-all;margin-top:6px;color:var(--text)">${esc(r2.key)}</div></div>`;
  }, 'Create key');
  $$('[data-rk]').forEach((b) => (b.onclick = async () => { if (confirm('Revoke this key? Systems using it stop working immediately.')) { await api(`/apikeys/${b.dataset.rk}`, { method: 'DELETE' }); viewIntegrations(); } }));
}

/* ================================================================== branding */
async function viewBranding() {
  if (!S.tenant && isPlatform()) return page('branding', head('Branding') + needTenant());
  const t = (await api('/tenants', { noTenant: true })).find((x) => x.id === (S.tenant || S.me.user.tenant_id));
  const th = structuredClone(t.theme);
  th.colors ||= {}; th.fonts ||= {}; th.hero ||= {};
  const C = [['bg', 'Background'], ['surface', 'Surface'], ['text', 'Text'], ['muted', 'Muted text'], ['primary', 'Buttons'], ['primaryText', 'Button text'], ['accent', 'Accent'], ['border', 'Lines'], ['soft', 'Soft fill']];
  const FONTS = [["'Didot','Bodoni 72','Playfair Display','Libre Baskerville',Georgia,serif", 'Elegant serif'], ["Georgia,'Times New Roman',serif", 'Classic serif'],
    ["'Helvetica Neue',Arial,sans-serif", 'Clean sans'], ["'Trebuchet MS','Segoe UI',Arial,sans-serif", 'Friendly sans'], ["ui-rounded,'SF Pro Rounded','Nunito',system-ui,sans-serif", 'Rounded']];
  page('branding', `${head('Branding', `White-label storefront for ${esc(t.name)} — every change previews live on the right`, `<a class="btn" href="/s/${t.slug}" target="_blank">Open store ↗</a>`)}
    <div class="split"><form class="card" id="bf" novalidate><div class="bd">
      <h3 style="margin:0 0 8px">Import from your website</h3><div id="bimp"></div><hr class="sep">
      <h3 style="margin:4px 0 8px">Logo</h3>
      <div class="logo-row"><div class="logo-pv" id="lpv"></div><div><input type="file" name="logo" accept="image/png,image/jpeg,image/webp,image/svg+xml"><div class="hint">PNG, JPG or SVG, max 300 KB. Shown in the store header instead of the wordmark.</div>
        <button type="button" class="btn sm" id="rmlogo" style="margin-top:8px">Remove logo</button></div></div>
      <div class="row" style="margin-top:14px"><label class="f"><span>Wordmark</span><input class="in" name="wordmark" value="${esc(th.wordmark || t.name)}"></label><label class="f"><span>Tagline</span><input class="in" name="tagline" value="${esc(th.tagline || '')}"></label></div>
      <h3 style="margin:4px 0 8px">Colours</h3><div class="colors">${C.map(([k, l]) => `<label><input type="color" data-c="${k}" value="${th.colors[k] || '#ffffff'}">${l}</label>`).join('')}</div>
      <div class="row" style="margin-top:14px"><label class="f"><span>Heading font</span><select class="in" name="head">${FONTS.map(([v, l]) => `<option value="${esc(v)}" ${th.fonts.head === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <label class="f"><span>Body font</span><select class="in" name="body">${FONTS.map(([v, l]) => `<option value="${esc(v)}" ${th.fonts.body === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>
      <div class="row"><label class="f"><span>Corner radius</span><input class="in" type="number" name="radius" min="0" max="24" value="${th.radius ?? 0}"></label>
        <label class="f"><span>Button text</span><select class="in" name="buttonCase"><option value="uppercase" ${th.buttonCase === 'uppercase' ? 'selected' : ''}>UPPERCASE</option><option value="none" ${th.buttonCase !== 'uppercase' ? 'selected' : ''}>Normal</option></select></label>
        <label class="f"><span>Language</span><select class="in" name="locale"><option value="en" ${t.settings.locale !== 'nl' ? 'selected' : ''}>English</option><option value="nl" ${t.settings.locale === 'nl' ? 'selected' : ''}>Nederlands</option></select></label></div>
      <label class="f"><span>Announcement bar</span><input class="in" name="announcement" value="${esc(th.announcement || '')}"></label>
      <label class="f"><span>Hero eyebrow</span><input class="in" name="eyebrow" value="${esc(th.hero.eyebrow || '')}"></label>
      <label class="f"><span>Hero title</span><input class="in" name="title" value="${esc(th.hero.title || '')}"></label>
      <label class="f"><span>Hero text</span><textarea class="in" name="subtitle">${esc(th.hero.subtitle || '')}</textarea></label>
      <label class="f"><span>Selling points (one per line)</span><textarea class="in" name="usp">${esc((th.usp || []).join('\n'))}</textarea></label>
      <label class="f"><span>Support email</span><input class="in" name="supportEmail" value="${esc(t.settings.supportEmail || '')}"></label>
      <label class="f"><span>Custom domains (one per line)</span><textarea class="in" name="domains" placeholder="giftcards.brand.com">${esc(t.domains.join('\n'))}</textarea><div class="hint">Point a CNAME to the platform; the store is served at the domain root.</div></label>
      <div id="berr"></div><button class="btn pri">Publish changes</button></div></form>
      <iframe class="preview-frame" id="pvf" src="/s/${t.slug}" title="Store preview"></iframe></div>`);
  const f = $('#bf'), frame = $('#pvf');
  const showLogo = () => { $('#lpv').innerHTML = th.logo ? `<img src="${esc(th.logo)}" alt="Logo">` : '<span class="faint">No logo</span>'; $('#rmlogo').hidden = !th.logo; };
  const push = () => frame.contentWindow.postMessage({ type: 'giftos:theme', theme: collect() }, location.origin);
  f.logo.addEventListener('change', () => readImage(f.logo.files[0], 300 * 1024, (d) => { th.logo = d; showLogo(); push(); }));
  $('#rmlogo').onclick = () => { th.logo = null; f.logo.value = ''; showLogo(); push(); };
  showLogo();
  const fontOption = (sel, stack, name) => {
    if (!stack) return;
    if (![...sel.options].some((o) => o.value === stack)) sel.append(new Option(`${name} (website)`, stack));
    sel.value = stack;
  };
  for (const [sel, stack] of [[f.head, th.fonts.head], [f.body, th.fonts.body]]) if (stack && ![...sel.options].some((o) => o.value === stack)) fontOption(sel, stack, stack.split(',')[0].replace(/'/g, ''));
  let undo = null;
  importPanel($('#bimp'), { url: th.sourceUrl || '', hint: 'We read the colours, fonts, logo and texts from your site and fill in the form below. Review the preview, then publish.',
    onResult: (r, out) => {
      undo = { th: structuredClone(collect()), vals: Object.fromEntries([...f.elements].filter((e) => e.name && e.type !== 'file').map((e) => [e.name, e.value])) };
      $$('[data-c]', f).forEach((i) => { if (r.colors[i.dataset.c]) i.value = r.colors[i.dataset.c]; });
      fontOption(f.head, r.fonts.head, r.fonts.headName); fontOption(f.body, r.fonts.body, r.fonts.bodyName);
      th.fontImport = r.fonts.googleFonts;
      if (r.radius != null) f.radius.value = r.radius;
      f.buttonCase.value = r.buttonCase;
      if (r.name) f.wordmark.value = r.name;
      if (r.headline) f.title.value = r.headline;
      if (r.description) f.subtitle.value = r.description;
      if (r.supportEmail) f.supportEmail.value = r.supportEmail;
      if (r.locale) f.locale.value = r.locale;
      if (r.logo) { th.logo = r.logo; showLogo(); }
      th.sourceUrl = r.url;
      push();
      const found = [r.palette.length && 'colours', (r.fonts.headName || r.fonts.bodyName) && `fonts (${esc([...new Set([r.fonts.headName, r.fonts.bodyName].filter(Boolean))].join(', '))})`, r.logo && 'logo', (r.headline || r.description) && 'texts'].filter(Boolean);
      out.innerHTML = `<div class="ok imp-res">Imported ${found.join(', ') || 'what we could find'} from ${esc(new URL(r.url).hostname)} ${swatches(r.palette)}
        <div class="hint" style="margin-top:6px">Nothing is live yet — check the preview, adjust what you like and press Publish changes.</div>
        <button type="button" class="btn sm" id="undoimp" style="margin-top:8px">Undo import</button></div>`;
      $('#undoimp').onclick = () => {
        for (const [k, v] of Object.entries(undo.vals)) if (f[k] && !(f[k] instanceof RadioNodeList)) f[k].value = v;
        Object.keys(th).forEach((k) => delete th[k]); Object.assign(th, undo.th);
        $$('[data-c]', f).forEach((i) => (i.value = th.colors[i.dataset.c] || i.value));
        showLogo(); push(); out.innerHTML = '';
      };
    } });
  const collect = () => {
    $$('[data-c]', f).forEach((i) => (th.colors[i.dataset.c] = i.value));
    Object.assign(th, { wordmark: f.wordmark.value, tagline: f.tagline.value, radius: +f.radius.value, buttonCase: f.buttonCase.value, announcement: f.announcement.value,
      usp: f.usp.value.split('\n').map((s) => s.trim()).filter(Boolean) });
    th.fonts = { head: f.head.value, body: f.body.value };
    th.hero = { ...th.hero, eyebrow: f.eyebrow.value, title: f.title.value, subtitle: f.subtitle.value };
    return th;
  };
  f.addEventListener('input', (e) => { if (e.target.closest('.imp')) return; push(); });
  f.addEventListener('change', (e) => { if (e.target.tagName === 'SELECT') push(); });
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api(`/tenants/${t.id}`, { method: 'PATCH', noTenant: true, body: { theme: collect(), settings: { locale: f.locale.value, supportEmail: f.supportEmail.value }, domains: f.domains.value.split('\n') } });
      toast('Published'); frame.src = frame.src;
    } catch (err) { $('#berr').innerHTML = `<div class="err">${esc(err.message)}</div>`; }
  });
}

/* ================================================================== tenants, team, audit */
async function viewTenants() {
  const list = await api('/tenants', { noTenant: true });
  page('tenants', `${head('Tenants', 'Brands running a white-label gift card program on the platform', '<button class="btn pri" id="nt">+ New tenant</button>')}
    <div class="card"><div class="tablewrap"><table class="t"><thead><tr><th>Brand</th><th>Store</th><th>Domains</th><th>Language</th><th>Status</th><th>Created</th></tr></thead>
      <tbody>${list.map((t) => `<tr class="click" data-t="${t.id}"><td><b>${esc(t.name)}</b></td><td><a href="/s/${t.slug}" target="_blank">/s/${esc(t.slug)} ↗</a></td><td class="faint">${esc(t.domains.join(', ') || '—')}</td><td>${esc(t.settings.locale || 'en')}</td><td>${statusPill(t.status)}</td><td>${d(t.created_at)}</td></tr>`).join('')}</tbody></table></div></div>`);
  $$('[data-t]').forEach((r) => r.addEventListener('click', (e) => { if (e.target.closest('a')) return; S.tenant = r.dataset.t; localStorage.setItem('giftos:tenant', S.tenant); location.hash = '#/branding'; }));
  $('#nt').onclick = () => modal('New tenant', `<label class="f"><span>Brand name</span><input class="in" name="name" required></label>
    <label class="f"><span>Store slug</span><input class="in" name="slug" placeholder="e.g. hema" pattern="[a-z0-9-]+" required><div class="hint">Store URL: /s/&lt;slug&gt;</div></label>
    <label class="f"><span>Admin email</span><input class="in" name="adminEmail" type="email"></label><label class="f"><span>Admin password</span><input class="in" name="adminPassword" type="password" autocomplete="new-password"><div class="hint">At least 10 characters</div></label>`,
  async (fd) => {
    const t = await api('/tenants', { method: 'POST', noTenant: true, body: Object.fromEntries(fd) });
    const me = await api('/me', { noTenant: true }); S.tenants = me.tenants; S.tenant = t.id; localStorage.setItem('giftos:tenant', t.id);
    toast('Tenant created — set up the branding next'); location.hash = '#/branding';
  }, 'Create tenant');
}
async function viewTeam() {
  const users = await api('/users');
  const roles = { platform_admin: 'Platform admin', tenant_admin: 'Admin', tenant_staff: 'Store staff' };
  page('team', `${head('Team', 'Admins manage everything for their brand; store staff can only look up and redeem cards.', !allMode() && isAdmin() ? '<button class="btn pri" id="nu">+ Add user</button>' : '')}
    <div class="card"><div class="tablewrap"><table class="t"><thead><tr><th>Name</th><th>Email</th>${!allMode() ? '' : '<th>Brand</th>'}<th>Role</th><th>Last sign-in</th></tr></thead>
      <tbody>${users.map((u) => `<tr><td><b>${esc(u.name)}</b></td><td>${esc(u.email)}</td>${!allMode() ? '' : `<td>${esc(u.tenant || 'Platform')}</td>`}<td>${roles[u.role]}</td><td>${dt(u.last_login_at)}</td></tr>`).join('')}</tbody></table></div></div>`);
  $('#nu')?.addEventListener('click', () => modal('Add user', `<label class="f"><span>Name</span><input class="in" name="name" required></label><label class="f"><span>Email</span><input class="in" name="email" type="email" required></label>
    <label class="f"><span>Role</span><select class="in" name="role"><option value="tenant_staff">Store staff</option><option value="tenant_admin">Admin</option></select></label>
    <label class="f"><span>Temporary password</span><input class="in" name="password" type="password" autocomplete="new-password" required></label>`,
  async (fd) => { await api('/users', { method: 'POST', body: Object.fromEntries(fd) }); toast('User added'); viewTeam(); }, 'Add user'));
}
async function viewAudit() {
  const rows = await api('/audit');
  page('audit', `${head('Audit log', 'Every sensitive action: sign-ins, code reveals, value changes, uploads, configuration')}
    <div class="card"><div class="tablewrap"><table class="t"><thead><tr><th>Time</th>${!allMode() ? '' : '<th>Brand</th>'}<th>User</th><th>Action</th><th>Target</th><th>Details</th><th>IP</th></tr></thead>
      <tbody>${rows.map((a) => `<tr><td>${dt(a.created_at)}</td>${!allMode() ? '' : `<td>${esc(a.tenant || '—')}</td>`}<td>${esc(a.user_email || '')}</td><td class="mono">${esc(a.action)}</td><td class="mono faint">${a.target?.startsWith('crd_') ? `<a href="#/cards/${esc(a.target)}">${esc(a.target)}</a>` : esc(a.target || '')}</td><td class="faint" style="max-width:280px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(a.details || '')}</td><td class="faint">${esc(a.ip || '')}</td></tr>`).join('') || '<tr><td colspan="7" class="faint" style="padding:24px;text-align:center">Nothing logged yet</td></tr>'}</tbody></table></div></div>`);
}

/* ================================================================== router */
async function route() {
  if (!S.me) return;
  const [, a, b] = (location.hash.slice(1) || '/').split('/');
  tip.hidden = true;
  const staff = S.me.user.role === 'tenant_staff';
  try {
    switch (a || (staff ? 'terminal' : 'dashboard')) {
      case 'dashboard': return await viewDashboard();
      case 'cards': return b ? await viewCard(b) : await viewCards();
      case 'issue': return await viewIssue();
      case 'products': return b ? await viewProduct(b) : await viewProducts();
      case 'pools': return await viewPools();
      case 'orders': return b ? await viewOrder(b) : await viewOrders();
      case 'terminal': return viewTerminal();
      case 'integrations': return await viewIntegrations();
      case 'branding': return await viewBranding();
      case 'tenants': return await viewTenants();
      case 'team': return await viewTeam();
      case 'audit': return await viewAudit();
      default: return await viewDashboard();
    }
  } catch (e) { if (S.me) page(a, `<div class="err">${esc(e.message)}</div>`); }
}
async function boot() {
  if (!S.token) return viewLogin();
  try {
    S.me = await api('/me', { noTenant: true });
    S.tenants = S.me.tenants;
    if (S.me.user.role !== 'platform_admin') S.tenant = '';
    else if (S.tenant && !S.tenants.some((t) => t.id === S.tenant)) S.tenant = '';
    route();
  } catch { viewLogin(); }
}
addEventListener('hashchange', route);
let rt; addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { if ((location.hash || '#/dashboard').startsWith('#/dashboard')) route(); }, 250); });
boot();
