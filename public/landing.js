import { cardSVG, esc } from '/shared/cardart.js';
const el = document.getElementById('stores');
const info = await fetch('/api/demo-info').then((r) => r.json());
if (info.demo) document.getElementById('demonote').hidden = false;
for (const { slug } of info.stores) {
  const r = await fetch(`/api/store/${slug}`).then((x) => (x.ok ? x.json() : null));
  if (!r) continue;
  const p = r.products[0];
  el.insertAdjacentHTML('beforeend', `<a class="tile" href="/s/${slug}"><div class="gcv">${cardSVG(p.design, { brand: r.tenant.theme.wordmark || r.tenant.name, seed: p.id })}</div><b>${esc(r.tenant.name)}</b><div style="color:#9ca3af;font-size:13px">/s/${slug} · ${r.products.length} designs</div></a>`);
}
