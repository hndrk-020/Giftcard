import { cardSVG, esc } from '/shared/cardart.js';
const el = document.getElementById('stores');
for (const slug of ['rituals', 'bol', 'vvv']) {
  const r = await fetch(`/api/store/${slug}`).then((x) => (x.ok ? x.json() : null));
  if (!r) continue;
  const p = r.products[0];
  el.insertAdjacentHTML('beforeend', `<a class="tile" href="/s/${slug}"><div class="gcv">${cardSVG(p.design, { brand: r.tenant.theme.wordmark || r.tenant.name, seed: p.id })}</div><b>${esc(r.tenant.name)}</b><div style="color:#9ca3af;font-size:13px">/s/${slug} · ${r.products.length} designs</div></a>`);
}
