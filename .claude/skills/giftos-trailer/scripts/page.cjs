// Shared: open the engine with a spec in a given format. Returns { browser, page, W, H, info }.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const DIMS = { landscape: [1920, 1080], portrait: [1080, 1920], square: [1080, 1080] };
async function open(specPath, format = 'landscape', scale = 1) {
  const spec = JSON.parse(fs.readFileSync(specPath, 'utf8'));
  spec.format = format;
  if (spec.shotsDir && !path.isAbsolute(spec.shotsDir)) spec.shotsDir = path.resolve(path.dirname(specPath), spec.shotsDir);
  const [W, H] = DIMS[format];
  const browser = await chromium.launch({ args: ['--allow-file-access-from-files'] });
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: scale });
  const errors = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.addInitScript(`window.SPEC = ${JSON.stringify(spec)};`);
  await page.goto('file://' + path.join(__dirname, 'engine.html'));
  if (spec.brand && spec.brand.fontCss) await page.addStyleTag({ url: spec.brand.fontCss }).catch((e) => errors.push('font: ' + e.message));
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => Promise.all([...document.images].map((i) => i.complete ? 0 : new Promise((r) => { i.onload = i.onerror = r; }))));
  const bad = await page.evaluate(() => [...document.images].filter((i) => !i.naturalWidth).map((i) => i.getAttribute('src')));
  bad.forEach((b) => errors.push('missing image: ' + b));
  const info = await page.evaluate(() => ({ duration: window.DURATION, cues: window.CUES, scenes: window.SCENES }));
  return { browser, page, W, H, info, errors, spec };
}
module.exports = { open, DIMS };
