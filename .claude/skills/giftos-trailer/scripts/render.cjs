// node render.cjs <spec.json> <format: landscape|portrait|square> <framesDir> [scale=1] [fps=30]
// Writes JPEG frames f00000.jpg… and timeline.json (duration, cue times) next to them.
const fs = require('fs'), path = require('path');
const { open } = require('./page.cjs');
(async () => {
  const [specPath, format = 'landscape', dir = 'frames', scale = '1', fps = '30'] = process.argv.slice(2);
  fs.mkdirSync(dir, { recursive: true });
  const { browser, page, info, errors } = await open(specPath, format, Number(scale));
  if (errors.length) { console.error('ERRORS:\n' + errors.join('\n')); process.exit(1); }
  fs.writeFileSync(path.join(dir, 'timeline.json'), JSON.stringify(info, null, 1));
  const cdp = await page.context().newCDPSession(page);
  const N = Math.round(info.duration * Number(fps)); const t0 = Date.now();
  for (let i = 0; i < N; i++) {
    await page.evaluate((t) => window.render(t), i / Number(fps));
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 94, optimizeForSpeed: true });
    fs.writeFileSync(path.join(dir, `f${String(i).padStart(5, '0')}.jpg`), Buffer.from(data, 'base64'));
    if (i % 150 === 0) console.log(`${format} ${i}/${N}  ${((Date.now() - t0) / 1000).toFixed(0)}s`);
  }
  await browser.close(); console.log('frames done', N);
})();
