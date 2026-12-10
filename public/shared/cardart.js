// Renders gift card artwork as SVG from a design object, so every tenant can create designs
// without a designer: { template, colors:[c1,c2], accent, ink, label }.
// Templates: bloom | leaves | waves | gold | confetti | minimal. An uploaded image overrides the art.

function prng(seedStr) {
  let h = 2166136261;
  for (const c of String(seedStr)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => ((h = Math.imul(h ^ (h >>> 15), 2246822507) ^ Math.imul(h ^ (h >>> 13), 3266489909)) >>> 0) / 4294967296;
}
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function flower(x, y, r, fill, rot) {
  let s = `<g transform="translate(${x} ${y}) rotate(${rot})" fill="${fill}">`;
  for (let i = 0; i < 5; i++) s += `<ellipse cx="0" cy="${-r * 0.55}" rx="${r * 0.38}" ry="${r * 0.6}" transform="rotate(${i * 72})" opacity=".85"/>`;
  return s + `<circle r="${r * 0.18}" fill="#fff" opacity=".7"/></g>`;
}
function leaf(x, y, len, rot, stroke) {
  return `<g transform="translate(${x} ${y}) rotate(${rot})" fill="none" stroke="${stroke}" stroke-width="2.2" stroke-linecap="round">
    <path d="M0 0 C ${len * 0.35} ${-len * 0.28}, ${len * 0.75} ${-len * 0.2}, ${len} 0 C ${len * 0.75} ${len * 0.2}, ${len * 0.35} ${len * 0.28}, 0 0 Z"/>
    <path d="M0 0 L ${len * 0.92} 0" opacity=".6"/></g>`;
}

export function cardSVG(design = {}, { brand = '', logo = null, amount = '', seed = 'x', image = null, showLabel = true } = {}) {
  const W = 856, H = 540;
  const [c1, c2] = design.colors || ['#eeeeee', '#cccccc'];
  const accent = design.accent || '#888', ink = design.ink || '#111';
  const rand = prng(seed + (design.template || ''));
  const id = 'g' + Math.floor(rand() * 1e9);
  let art = '';
  switch (design.template) {
    case 'bloom':
      for (let i = 0; i < 14; i++) art += flower(380 + rand() * 520, -40 + rand() * 620, 30 + rand() * 60, i % 3 ? accent : '#ffffff', rand() * 360);
      art += `<path d="M420 560 C 520 380, 640 300, 900 180" stroke="${ink}" stroke-opacity=".25" stroke-width="5" fill="none"/>`;
      break;
    case 'leaves':
      for (let i = 0; i < 16; i++) art += leaf(420 + rand() * 460, 20 + rand() * 520, 90 + rand() * 110, -60 + rand() * 120, i % 2 ? accent : ink + '55');
      break;
    case 'waves':
      for (let i = 0; i < 9; i++) {
        const y = 230 + i * 38, a = 18 + i * 3;
        art += `<path d="M0 ${y} C 200 ${y - a}, 330 ${y + a}, 520 ${y} S 760 ${y - a}, ${W} ${y}" fill="none" stroke="${i % 2 ? accent : '#ffffff'}" stroke-opacity="${0.25 + i * 0.07}" stroke-width="${3 + i * 0.6}"/>`;
      }
      break;
    case 'gold':
      for (let i = 0; i < 11; i++) art += `<circle cx="${700}" cy="${120}" r="${60 + i * 46}" fill="none" stroke="${accent}" stroke-opacity="${0.75 - i * 0.06}" stroke-width="${i % 3 ? 1.2 : 2.4}"/>`;
      art += `<circle cx="700" cy="120" r="26" fill="${accent}"/>`;
      break;
    case 'confetti':
      for (let i = 0; i < 70; i++) {
        const x = rand() * W, y = rand() * H * 0.72, col = [accent, ink, '#ffffff', c2][i % 4];
        art += i % 3 ? `<circle cx="${x}" cy="${y}" r="${3 + rand() * 7}" fill="${col}" opacity=".8"/>`
          : `<rect x="${x}" y="${y}" width="${8 + rand() * 10}" height="${4 + rand() * 4}" fill="${col}" transform="rotate(${rand() * 180} ${x} ${y})" opacity=".8"/>`;
      }
      break;
    default: // minimal
      art += `<rect x="28" y="28" width="${W - 56}" height="${H - 56}" fill="none" stroke="${accent}" stroke-width="2" opacity=".8"/>`;
      art += `<circle cx="${W - 150}" cy="150" r="70" fill="none" stroke="${accent}" stroke-width="2"/><circle cx="${W - 150}" cy="150" r="8" fill="${accent}"/>`;
  }
  const bg = image
    ? `<image href="${esc(image)}" x="0" y="0" width="${W}" height="${H}" preserveAspectRatio="xMidYMid slice"/>`
    : `<rect width="${W}" height="${H}" fill="url(#${id})"/>${art}`;
  return `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${esc(design.label || 'Gift card')}">
  <defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient>
  <clipPath id="${id}c"><rect width="${W}" height="${H}" rx="28"/></clipPath></defs>
  <g clip-path="url(#${id}c)">${bg}
  ${design.showLogo && logo && /^data:image\//.test(logo) ? `<image href="${esc(logo)}" x="56" y="44" width="300" height="72" preserveAspectRatio="xMinYMid meet"/>` : `<text x="56" y="92" fill="${ink}" font-family="Georgia, 'Times New Roman', serif" font-size="40" letter-spacing="6">${esc(brand)}</text>`}
  ${showLabel ? `<text x="56" y="${H - 60}" fill="${ink}" font-family="Georgia, serif" font-size="46" font-style="italic">${esc(design.label || '')}</text>` : ''}
  ${amount ? `<text x="${W - 56}" y="${H - 60}" text-anchor="end" fill="${ink}" font-family="'Helvetica Neue', Arial, sans-serif" font-size="52" font-weight="300">${esc(amount)}</text>` : ''}
  </g></svg>`;
}

export const eur = (cents, opts = {}) => new Intl.NumberFormat(opts.locale || 'nl-NL', { style: 'currency', currency: opts.currency || 'EUR', minimumFractionDigits: cents % 100 === 0 && opts.compact ? 0 : 2 }).format(cents / 100);
export { esc };
