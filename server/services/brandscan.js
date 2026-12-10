// Brand import: fetch a public website and derive a starting theme from it — colours, fonts, corner
// radius, button style, logo, name and copy. Pure string parsing (no DOM), so it runs on Node and Workers.
import { AppError } from './giftcards.js';

const MAX_HTML = 1_500_000, MAX_CSS = 600_000, MAX_IMG = 1_000_000, MAX_LOGO = 300_000, TIMEOUT = 8000;
const UA = 'Mozilla/5.0 (compatible; GiftcardBrandImport/1.0)';

/* ------------------------------------------------------------------ safe fetching */
const PRIVATE_V4 = [/^0\./, /^10\./, /^127\./, /^169\.254\./, /^172\.(1[6-9]|2\d|3[01])\./, /^192\.168\./, /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./, /^22[4-9]\./, /^2[3-5]\d\./];
const isPrivateIp = (h) => {
  const x = h.replace(/^\[|\]$/g, '').toLowerCase();
  if (/^\d+\.\d+\.\d+\.\d+$/.test(x)) return PRIVATE_V4.some((r) => r.test(x));
  if (x.includes(':')) return x === '::' || x === '::1' || /^(fc|fd|fe80)/.test(x) || /^::ffff:/.test(x);
  return false;
};

async function assertPublicHost(u, allowPrivate) {
  if (!/^https?:$/.test(u.protocol)) throw new AppError(400, 'Only http and https addresses can be imported');
  if (u.username || u.password) throw new AppError(400, 'Addresses with a username or password are not supported');
  if (u.port && !['80', '443'].includes(u.port) && !allowPrivate) throw new AppError(400, 'Only standard web ports can be imported');
  if (allowPrivate) return;
  const h = u.hostname.toLowerCase();
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal') || !h.includes('.') || isPrivateIp(h)) {
    throw new AppError(400, 'That address is not a public website');
  }
  // On Node, also check where the name resolves to (Workers cannot reach private networks anyway).
  if (globalThis.process?.release?.name === 'node' && !globalThis.navigator?.userAgent?.includes('Cloudflare')) {
    try {
      const dns = await import('node:dns/promises');
      const addrs = await dns.lookup(h, { all: true });
      if (addrs.some((a) => isPrivateIp(a.address))) throw new AppError(400, 'That address is not a public website');
    } catch (e) { if (e instanceof AppError) throw e; }
  }
}

async function readCapped(res, max) {
  const reader = res.body?.getReader();
  if (!reader) return new Uint8Array(await res.arrayBuffer()).slice(0, max);
  const chunks = []; let n = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value); n += value.length;
    if (n >= max) { reader.cancel().catch(() => {}); break; }
  }
  const out = new Uint8Array(Math.min(n, max)); let o = 0;
  for (const c of chunks) { const k = Math.min(c.length, out.length - o); out.set(c.subarray(0, k), o); o += k; if (o >= out.length) break; }
  return out;
}

async function safeFetch(url, { max, accept, allowPrivate }) {
  let u = new URL(url);
  for (let hop = 0; hop < 4; hop++) {
    await assertPublicHost(u, allowPrivate);
    const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), TIMEOUT);
    let res;
    try {
      res = await fetch(u.href, { redirect: 'manual', signal: ctl.signal, headers: { 'user-agent': UA, accept, 'accept-language': 'en,nl;q=0.8' } });
    } catch (e) {
      clearTimeout(timer);
      throw new AppError(502, ctl.signal.aborted ? 'The website took too long to respond' : 'Could not reach that website');
    }
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      clearTimeout(timer); u = new URL(res.headers.get('location'), u); continue;
    }
    try {
      if (!res.ok) throw new AppError(502, `The website answered with status ${res.status}`);
      const bytes = await readCapped(res, max);
      return { url: u, type: (res.headers.get('content-type') || '').toLowerCase(), bytes };
    } finally { clearTimeout(timer); }
  }
  throw new AppError(502, 'The website redirected too many times');
}
const decode = (b) => new TextDecoder('utf-8', { fatal: false }).decode(b);

/* ------------------------------------------------------------------ colour helpers */
const NAMED = { white: '#ffffff', black: '#000000', red: '#ff0000', navy: '#000080', green: '#008000', blue: '#0000ff', orange: '#ffa500', gold: '#ffd700', purple: '#800080', teal: '#008080', maroon: '#800000' };
function parseColor(s) {
  s = s.trim().toLowerCase();
  if (NAMED[s]) return NAMED[s];
  let m = s.match(/^#([0-9a-f]{3,8})$/);
  if (m) {
    let h = m[1];
    if (h.length === 3 || h.length === 4) h = [...h.slice(0, 3)].map((c) => c + c).join('');
    else if (h.length === 8) { if (parseInt(h.slice(6), 16) < 200) return null; h = h.slice(0, 6); }
    else if (h.length !== 6) return null;
    return '#' + h;
  }
  m = s.match(/^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/);
  if (m) {
    if (m[4] != null) { const a = m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]); if (a < 0.8) return null; }
    return '#' + [m[1], m[2], m[3]].map((x) => Math.min(255, +x).toString(16).padStart(2, '0')).join('');
  }
  return null;
}
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const hex = (r) => '#' + r.map((x) => Math.round(Math.max(0, Math.min(255, x))).toString(16).padStart(2, '0')).join('');
const mix = (a, b, t) => { const A = rgb(a), B = rgb(b); return hex(A.map((x, i) => x + (B[i] - x) * t)); };
function hsl(h) {
  const [r, g, b] = rgb(h).map((x) => x / 255); const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
  if (mx === mn) return [0, 0, l];
  const d = mx - mn, s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  const hh = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [hh * 60, s, l];
}
const lum = (h) => { const c = rgb(h).map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const onColor = (bg) => (contrast(bg, '#ffffff') >= 3 || contrast(bg, '#ffffff') >= contrast(bg, '#111111') ? '#ffffff' : '#111111');
const isChromatic = (h) => { const [, s, l] = hsl(h); return s > 0.3 && l > 0.2 && l < 0.85; };
const hueDist = (a, b) => { const d = Math.abs(hsl(a)[0] - hsl(b)[0]); return Math.min(d, 360 - d); };

/* ------------------------------------------------------------------ html helpers */
const attr = (tag, name) => { const m = tag.match(new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i')); return m ? (m[2] ?? m[3] ?? m[4] ?? '').trim() : null; };
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', mdash: '—', ndash: '–', rsquo: '’', lsquo: '‘', eacute: 'é', euml: 'ë' };
const unent = (s) => s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) => e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e.toLowerCase()] ?? m);
const clean = (s, n = 160) => unent(String(s || '').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim().slice(0, n);
function metas(html) {
  const out = {};
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
    const k = (attr(m[0], 'property') || attr(m[0], 'name') || attr(m[0], 'itemprop') || '').toLowerCase(); const v = attr(m[0], 'content');
    if (k && v && !(k in out)) out[k] = unent(v);
  }
  return out;
}

/* ------------------------------------------------------------------ fonts */
const GENERIC = new Set(['serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui', 'ui-sans-serif', 'ui-serif', 'ui-monospace', 'ui-rounded', 'inherit', 'initial', 'unset', '-apple-system', 'blinkmacsystemfont', 'emoji', 'math']);
const SYSTEM = /^(arial|helvetica|helvetica neue|segoe ui|roboto|times|times new roman|georgia|verdana|tahoma|trebuchet ms|courier|courier new|apple color emoji|segoe ui emoji|segoe ui symbol|noto color emoji|sf pro.*|icons?|.*icon.*|font awesome.*|fontawesome|material.*|swiper-icons|slick)$/i;
const SERIF = /(serif|garamond|didot|bodoni|playfair|baskerville|caslon|lora|merriweather|georgia|times|cormorant|libre|crimson|spectral|fraunces|dm serif|prata|cinzel|tiempos|freight|canela|domaine|ogg|recoleta|chronicle|minion)/i;
const ROUNDED = /(nunito|quicksand|varela round|rounded|comfortaa|fredoka|baloo|m plus rounded)/i;
const fallbackFor = (name) => (SERIF.test(name) && !/sans/i.test(name) ? 'Georgia,serif' : ROUNDED.test(name) ? "ui-rounded,'Nunito',system-ui,sans-serif" : "'Helvetica Neue',Arial,sans-serif");
const firstFamily = (decl) => decl.split(',').map((x) => x.trim().replace(/^['"]|['"]$/g, '')).find((x) => x && !GENERIC.has(x.toLowerCase()) && !x.startsWith('var(')) || null;

/* ------------------------------------------------------------------ main */
export async function scanBrand(input, { allowPrivate = false } = {}) {
  let raw = String(input || '').trim();
  if (!raw) throw new AppError(400, 'Enter a website address');
  if (!/^https?:\/\//i.test(raw)) raw = 'https://' + raw;
  let start; try { start = new URL(raw); } catch { throw new AppError(400, 'That is not a valid web address'); }

  const page = await safeFetch(start.href, { max: MAX_HTML, accept: 'text/html,application/xhtml+xml', allowPrivate });
  if (page.type && !/html|xml|text\/plain/.test(page.type)) throw new AppError(400, 'That address is not a web page');
  const html = decode(page.bytes);
  const base = new URL(attr(html.match(/<base\b[^>]*>/i)?.[0] || '', 'href') || page.url.href, page.url);
  const abs = (u) => { try { const x = new URL(unent(u), base); return /^https?:$/.test(x.protocol) ? x.href : null; } catch { return null; } };
  const meta = metas(html);

  /* --- stylesheets: inline + up to 4 linked */
  let css = [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]).join('\n');
  const inlineStyles = [...html.matchAll(/\sstyle\s*=\s*"([^"]*)"/gi)].map((m) => m[1]).join(';\n');
  const sheetUrls = [], googleFonts = [];
  for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
    const rel = (attr(m[0], 'rel') || '').toLowerCase(); const href = attr(m[0], 'href');
    if (!href || !rel.includes('stylesheet') && !(rel.includes('preload') && /\.css/i.test(href))) continue;
    const u = abs(href); if (!u) continue;
    if (/fonts\.googleapis\.com/.test(u)) googleFonts.push(u); else if (sheetUrls.length < 4 && !sheetUrls.includes(u)) sheetUrls.push(u);
  }
  const sheets = await Promise.all(sheetUrls.map((u) => safeFetch(u, { max: MAX_CSS, accept: 'text/css,*/*;q=0.1', allowPrivate }).then((r) => decode(r.bytes)).catch(() => '')));
  css += '\n' + sheets.join('\n');
  for (const m of css.matchAll(/@import\s+(?:url\()?['"]?([^'")\s;]+)/gi)) { const u = abs(m[1]); if (u && /fonts\.googleapis\.com/.test(u)) googleFonts.push(u); }
  css = css.replace(/\/\*[\s\S]*?\*\//g, '');

  /* --- colours */
  const score = new Map(); const bump = (c, w) => { if (c) score.set(c, (score.get(c) || 0) + w); };
  const bgScore = new Map(), textScore = new Map();
  const vars = {};
  for (const m of css.matchAll(/(--[\w-]+)\s*:\s*([^;}{]+)/g)) vars[m[1].toLowerCase()] = m[2].trim();
  const resolve = (v, d = 0) => { v = v.trim().replace(/!important/, '').trim(); const r = v.match(/^var\(\s*(--[\w-]+)\s*(?:,\s*([^)]+))?\)$/i); if (r && d < 5) return vars[r[1].toLowerCase()] != null ? resolve(vars[r[1].toLowerCase()], d + 1) : r[2] ? resolve(r[2], d + 1) : null; return parseColor(v); };
  for (const [k, v] of Object.entries(vars)) {
    const c = resolve(v); if (!c) continue;
    const w = /(primary|brand|accent|main|theme|highlight|cta|button)/.test(k) ? 25 : /(secondary|link)/.test(k) ? 10 : 2;
    bump(c, w);
  }
  const rules = (css + '\n' + inlineStyles).matchAll(/([^{}]*)\{([^{}]*)\}|((?:^|;)\s*[\w-]+\s*:[^;]+)/g);
  const decls = [];
  for (const r of rules) {
    const sel = (r[1] || '').toLowerCase(); const body = r[2] ?? r[3] ?? '';
    for (const d of body.matchAll(/([\w-]+)\s*:\s*([^;]+)/g)) decls.push([sel, d[1].toLowerCase(), d[2]]);
  }
  for (const [sel, prop, val] of decls) {
    const isBtn = /(btn|button|cta|primary|\.nav|header|badge|tag|price)/.test(sel);
    if (prop === 'background-color' || prop === 'background') {
      for (const tok of val.match(/#[0-9a-f]{3,8}\b|rgba?\([^)]*\)|var\([^)]*\)/gi) || []) {
        const c = resolve(tok); if (!c) continue;
        bump(c, isBtn ? 6 : 2);
        if (/(^|[\s,])(body|html|main|:root)\b/.test(sel) || sel === '') bump2(bgScore, c, /(body|html)/.test(sel) ? 20 : 1);
      }
    } else if (prop === 'color') {
      const c = resolve(val); if (!c) continue;
      bump(c, isBtn ? 3 : 1); bump2(textScore, c, /(^|[\s,])(body|html|p|:root)\b/.test(sel) ? 8 : 1);
    } else if (/^border(-[a-z]+)?(-color)?$/.test(prop) || prop === 'fill' || prop === 'stroke' || prop === 'outline-color') {
      for (const tok of val.match(/#[0-9a-f]{3,8}\b|rgba?\([^)]*\)|var\([^)]*\)/gi) || []) bump(resolve(tok), 1);
    }
  }
  function bump2(map, c, w) { if (c) map.set(c, (map.get(c) || 0) + w); }
  const themeColor = parseColor(meta['theme-color'] || meta['msapplication-tilecolor'] || '');
  if (themeColor) bump(themeColor, isChromatic(themeColor) ? 40 : 4);

  const ranked = [...score.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c);
  const chroma = ranked.filter(isChromatic);
  const primary = (themeColor && isChromatic(themeColor) ? themeColor : chroma[0]) || ranked.find((c) => { const l = hsl(c)[2]; return l > 0.08 && l < 0.35; }) || '#1d1d1b';
  const accent = chroma.find((c) => c !== primary && hueDist(c, primary) > 25 && Math.abs(hsl(c)[2] - hsl(primary)[2]) < 0.45) || chroma.find((c) => c !== primary) || primary;
  const pickBy = (map, ok) => [...map.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c).find(ok);
  const bg = pickBy(bgScore, (c) => lum(c) > 0.75) || '#ffffff';
  const text = pickBy(textScore, (c) => lum(c) < 0.12 && contrast(c, bg) > 7) || (lum(bg) > 0.5 ? '#1d1d1b' : '#f5f5f5');
  const colors = {
    bg, surface: lum(bg) > 0.9 ? '#ffffff' : mix(bg, '#ffffff', 0.6), text, muted: mix(text, bg, 0.42),
    primary, primaryText: onColor(primary), accent, border: mix(text, bg, 0.86), soft: mix(primary, bg, 0.92),
  };
  const palette = [...new Set([primary, accent, ...chroma.slice(0, 6)])].slice(0, 6);

  /* --- fonts */
  const famCount = new Map(), headCount = new Map();
  for (const [sel, prop, val] of decls) {
    if (prop !== 'font-family' && prop !== 'font') continue;
    const v = prop === 'font' ? (val.match(/(?:\d[\w.%]*\s*(?:\/\s*[\w.%]+)?\s+)(.+)$/)?.[1] || '') : val;
    const resolved = v.replace(/var\(\s*(--[\w-]+)[^)]*\)/g, (m, k) => vars[k.toLowerCase()] || '');
    const f = firstFamily(resolved); if (!f || SYSTEM.test(f)) continue;
    famCount.set(f, (famCount.get(f) || 0) + (/(body|html|:root)\b/.test(sel) ? 10 : 1));
    if (/(^|[\s,])(h1|h2|h3|\.h1|\.h2|\.title|\.heading|\.headline|\.display|\.hero)/.test(sel)) headCount.set(f, (headCount.get(f) || 0) + 1);
  }
  for (const [k, v] of Object.entries(vars)) if (/font|family|ff-/.test(k)) { const f = firstFamily(v); if (f && !SYSTEM.test(f)) famCount.set(f, (famCount.get(f) || 0) + 3); }
  const gfFamilies = [];
  for (const u of googleFonts) for (const m of u.matchAll(/family=([^&:]+)/g)) for (const fam of decodeURIComponent(m[1]).split('|')) gfFamilies.push(fam.split(':')[0].replace(/\+/g, ' ').trim());
  for (const f of gfFamilies) famCount.set(f, (famCount.get(f) || 0) + 2);
  const byCount = (m) => [...m.entries()].sort((a, b) => b[1] - a[1]).map(([f]) => f);
  const bodyName = byCount(famCount)[0] || null;
  const headName = byCount(headCount)[0] || byCount(famCount).find((f) => f !== bodyName && SERIF.test(f)) || bodyName;
  const isGoogle = (n) => n && gfFamilies.some((g) => g.toLowerCase() === n.toLowerCase());
  const fontImport = [...new Set([headName, bodyName].filter(isGoogle))].map((n) => `https://fonts.googleapis.com/css2?family=${encodeURIComponent(n).replace(/%20/g, '+')}:wght@300;400;500;600;700&display=swap`);
  const stack = (n) => (n ? `'${n.replace(/'/g, '')}',${fallbackFor(n)}` : null);
  const fonts = { head: stack(headName), body: stack(bodyName), headName, bodyName, googleFonts: fontImport };

  /* --- shape: corner radius and button case */
  const radii = [];
  let upper = 0;
  for (const [sel, prop, val] of decls) {
    if (prop === 'border-radius' && /(btn|button|card|input|cta)/.test(sel)) { const px = parseFloat(val); if (/px/.test(val) && px >= 0 && px <= 40) radii.push(px); else if (/rem/.test(val) && px <= 2.5) radii.push(px * 16); }
    if (prop === 'text-transform' && /uppercase/.test(val) && /(btn|button|cta|nav)/.test(sel)) upper++;
  }
  radii.sort((a, b) => a - b);
  const radius = radii.length ? Math.min(24, Math.round(radii[Math.floor(radii.length / 2)])) : null;

  /* --- name and copy */
  const title = clean(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '', 200);
  const name = clean(meta['og:site_name'] || meta['application-name'] || title.split(/\s[|\-–—·:]\s/).map((s) => s.trim()).filter(Boolean).sort((a, b) => a.length - b.length)[0] || page.url.hostname.replace(/^www\./, ''), 60);
  const description = clean(meta['og:description'] || meta.description || meta['twitter:description'] || '', 220);
  const h1 = clean(html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1] || '', 90);
  const email = (html.match(/mailto:([^"'?\s>]+@[^"'?\s>]+)/i)?.[1] || '').toLowerCase().slice(0, 120) || null;
  const htmlLang = (attr(html.match(/<html\b[^>]*>/i)?.[0] || '', 'lang') || '').slice(0, 2).toLowerCase();

  /* --- images: logo and a hero image for card artwork */
  const logoCands = [];
  for (const m of html.matchAll(/<img\b[^>]*>/gi)) {
    const tag = m[0]; const blob = `${attr(tag, 'class') || ''} ${attr(tag, 'id') || ''} ${attr(tag, 'alt') || ''} ${attr(tag, 'src') || ''}`.toLowerCase();
    const src = attr(tag, 'src') || attr(tag, 'data-src'); if (!src || src.startsWith('data:')) continue;
    if (/logo/.test(blob)) logoCands.push({ u: abs(src), w: /\.svg(\?|$)/i.test(src) ? 3 : 2 });
  }
  for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
    const rel = (attr(m[0], 'rel') || '').toLowerCase(); const href = attr(m[0], 'href');
    if (href && /apple-touch-icon/.test(rel)) logoCands.push({ u: abs(href), w: 1 });
  }
  if (meta['og:logo']) logoCands.push({ u: abs(meta['og:logo']), w: 4 });
  logoCands.sort((a, b) => b.w - a.w);
  const heroUrl = abs(meta['og:image'] || meta['og:image:url'] || meta['twitter:image'] || '');
  const asDataUrl = async (u, max) => {
    if (!u) return null;
    try {
      const r = await safeFetch(u, { max: max + 1, accept: 'image/avif,image/webp,image/png,image/jpeg,image/svg+xml;q=0.8', allowPrivate });
      if (r.bytes.length > max) return null;
      const type = r.type.split(';')[0].trim() || (/\.svg/i.test(u) ? 'image/svg+xml' : /\.png/i.test(u) ? 'image/png' : 'image/jpeg');
      if (!/^image\/(png|jpeg|webp|svg\+xml)$/.test(type)) return null;
      let bin = ''; for (let i = 0; i < r.bytes.length; i += 0x8000) bin += String.fromCharCode(...r.bytes.subarray(i, i + 0x8000));
      return `data:${type};base64,${btoa(bin)}`;
    } catch { return null; }
  };
  let logo = null;
  for (const c of logoCands.filter((c) => c.u).slice(0, 3)) { logo = await asDataUrl(c.u, MAX_LOGO); if (logo) break; }
  // SVG logos are only used as <img>, which never runs their scripts; still drop any that carry script.
  if (logo?.startsWith('data:image/svg+xml') && /<script|on\w+=/i.test(atob(logo.split(',')[1]))) logo = null;
  const heroImage = (await asDataUrl(heroUrl, MAX_IMG)) || null;

  return {
    url: page.url.href, name, title, description, headline: h1, supportEmail: email, locale: htmlLang === 'nl' ? 'nl' : htmlLang === 'en' ? 'en' : null,
    colors, palette, fonts, radius, buttonCase: upper >= 2 ? 'uppercase' : 'none', logo, heroImage,
    card: {
      bold: { colors: [primary, mix(primary, '#000000', 0.25)], accent: accent !== primary ? accent : onColor(primary), ink: onColor(primary) },
      light: { colors: [mix(primary, '#ffffff', 0.88), mix(primary, '#ffffff', 0.7)], accent: primary, ink: contrast(text, mix(primary, '#ffffff', 0.8)) > 4.5 ? text : '#1d1d1b' },
    },
  };
}
