// CLI: seed the local database with demo data.  PROFILE=public uses fictional brands.
import fs from 'node:fs';
import path from 'node:path';
import { initNode, DATA_DIR } from './drivers/node-sqlite.js';
import { seedDemo, demoLogins } from './services/seed-data.js';

initNode();
const profile = process.env.PROFILE || 'pitch';
console.time('seed');
const r = seedDemo({ profile });
console.timeEnd('seed');
if (!r) { console.log('Database already seeded. Run `npm run reset` to start over.'); process.exit(0); }
fs.writeFileSync(path.join(DATA_DIR, 'demo-api-key.txt'), r.apiKey + '\n', { mode: 0o600 });
const L = demoLogins(profile);
console.log(`Stores: ${r.tenants.map((s) => '/s/' + s).join('  ')}
Demo logins (admin at /admin):
  Platform admin   ${L.platform.join('  ')}
${L.brand.map((b) => '  Brand admin      ' + b.join('  ')).join('\n')}
  Store staff      ${L.store.join('  ')}
Merchant API key: saved to data/demo-api-key.txt`);
