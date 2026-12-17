// node preview.cjs <spec.json> <format> <outDir>
// Two stills per scene (just after its text lands, and near its end) + a QA report of text that leaves
// the safe area or overlaps. Prints the timeline. Exit code 2 when QA finds problems.
const fs = require('fs'), path = require('path');
const { open } = require('./page.cjs');
(async () => {
  const [specPath, format = 'landscape', out = 'preview'] = process.argv.slice(2);
  fs.mkdirSync(out, { recursive: true });
  const { browser, page, info, errors } = await open(specPath, format, 1);
  const problems = [...errors];
  console.log(`duration ${info.duration.toFixed(2)}s · cues ${info.cues.join(', ')}`);
  let k = 0;
  for (const [i, s] of info.scenes.entries()) {
    const next = info.scenes[i + 1]; const end = next ? next.a - .15 : s.b - .35;
    for (const f of [Math.min(s.a + 3.2, end - .3), end]) {
      const issues = await page.evaluate((t) => window.qa(t), f);
      issues.forEach((x) => problems.push(`scene ${i + 1} (${s.type}) @${f.toFixed(1)}s: ${x}`));
      await page.screenshot({ path: path.join(out, `s${String(++k).padStart(2, '0')}_${s.type}_${f.toFixed(1)}.jpg`), type: 'jpeg', quality: 80 });
    }
  }
  await browser.close();
  const files = fs.readdirSync(out).filter((f) => /^s\d+_.*\.jpg$/.test(f)).sort();
  fs.writeFileSync(path.join(out, 'files.txt'), files.join('\n'));
  if (problems.length) { console.log('QA PROBLEMS:\n' + [...new Set(problems)].join('\n')); process.exitCode = 2; } else console.log('QA: no text outside the safe area, no overlaps');
})();
