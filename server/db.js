// Storage layer. The SQL is plain SQLite; a driver supplies execution:
//  - Node:       drivers/node-sqlite.js (built-in node:sqlite)
//  - Cloudflare: worker/index.js (Durable Object SQLite storage)
// All money is stored as integer cents. All timestamps are ISO-8601 UTC strings.
export const SCHEMA = `
CREATE TABLE IF NOT EXISTS tenants (
  id TEXT PRIMARY KEY,
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',          -- active | suspended
  theme TEXT NOT NULL DEFAULT '{}',               -- white-label branding (JSON)
  settings TEXT NOT NULL DEFAULT '{}',            -- currency, validity, limits (JSON)
  domains TEXT NOT NULL DEFAULT '[]',             -- custom domains mapped to this storefront
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  tenant_id TEXT REFERENCES tenants(id),          -- NULL = platform user
  email TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL,                             -- platform_admin | tenant_admin | tenant_staff
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_login_at TEXT
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'General',
  design TEXT NOT NULL DEFAULT '{}',              -- card art (JSON) rendered by /shared/cardart.js
  image_data TEXT,                                -- optional uploaded artwork (data URL)
  denominations TEXT NOT NULL DEFAULT '[]',       -- cents
  allow_custom INTEGER NOT NULL DEFAULT 1,
  min_amount INTEGER NOT NULL DEFAULT 500,
  max_amount INTEGER NOT NULL DEFAULT 50000,
  code_source TEXT NOT NULL DEFAULT 'internal',   -- internal | pool | epay
  epay_product_id TEXT,                           -- EAN / product code at ePay
  low_stock_threshold INTEGER NOT NULL DEFAULT 50,
  validity_months INTEGER NOT NULL DEFAULT 24,
  active INTEGER NOT NULL DEFAULT 1,
  sort INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS code_batches (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  product_id TEXT NOT NULL REFERENCES products(id),
  filename TEXT,
  count INTEGER NOT NULL,
  duplicates INTEGER NOT NULL DEFAULT 0,
  created_by TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS code_pool (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  product_id TEXT NOT NULL REFERENCES products(id),
  batch_id TEXT REFERENCES code_batches(id),
  code_enc TEXT NOT NULL,
  code_hmac TEXT NOT NULL,
  pin_enc TEXT,
  face_value INTEGER,                             -- optional fixed value printed on the code
  status TEXT NOT NULL DEFAULT 'available',       -- available | assigned | void
  assigned_card_id TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (tenant_id, code_hmac)
);
CREATE INDEX IF NOT EXISTS ix_pool_stock ON code_pool(product_id, status);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  number TEXT NOT NULL,
  access_token TEXT NOT NULL,
  buyer_email TEXT NOT NULL,
  buyer_name TEXT,
  items TEXT NOT NULL,                            -- JSON line items
  total INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',         -- pending | paid | failed | refunded
  payment_provider TEXT,
  payment_method TEXT,
  payment_ref TEXT,
  channel TEXT NOT NULL DEFAULT 'web',            -- web | mobile | b2b
  created_at TEXT NOT NULL,
  paid_at TEXT
);
CREATE INDEX IF NOT EXISTS ix_orders_tenant ON orders(tenant_id, created_at);

CREATE TABLE IF NOT EXISTS cards (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  product_id TEXT REFERENCES products(id),
  order_id TEXT REFERENCES orders(id),
  code_enc TEXT NOT NULL,                         -- AES-256-GCM encrypted
  code_hmac TEXT NOT NULL,                        -- keyed hash for lookups
  code_last4 TEXT NOT NULL,
  pin_enc TEXT,
  initial_value INTEGER NOT NULL,
  balance INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'EUR',
  status TEXT NOT NULL DEFAULT 'active',          -- active | blocked | expired | void
  source TEXT NOT NULL,                           -- internal | pool | epay | bulk
  external_ref TEXT,
  recipient_name TEXT, recipient_email TEXT, sender_name TEXT, message TEXT,
  delivery_date TEXT,
  failed_pin_attempts INTEGER NOT NULL DEFAULT 0,
  issued_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  UNIQUE (tenant_id, code_hmac)
);
CREATE INDEX IF NOT EXISTS ix_cards_tenant ON cards(tenant_id, issued_at);
CREATE INDEX IF NOT EXISTS ix_cards_order ON cards(order_id);
CREATE INDEX IF NOT EXISTS ix_cards_product ON cards(product_id);

CREATE TABLE IF NOT EXISTS transactions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  card_id TEXT NOT NULL REFERENCES cards(id),
  type TEXT NOT NULL,                             -- issue | redeem | topup | refund | adjust | reversal | expire | void
  amount INTEGER NOT NULL,                        -- signed: + adds value, - removes value
  balance_after INTEGER NOT NULL,
  channel TEXT NOT NULL,                          -- web | mobile | b2b | pos | webshop | admin | api
  reference TEXT,
  idempotency_key TEXT,
  reverses_id TEXT,
  actor TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_tx_card ON transactions(card_id, created_at);
CREATE INDEX IF NOT EXISTS ix_tx_tenant ON transactions(tenant_id, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS ux_tx_idem ON transactions(tenant_id, idempotency_key) WHERE idempotency_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS provider_configs (
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  provider TEXT NOT NULL,                         -- epay | payments
  enabled INTEGER NOT NULL DEFAULT 0,
  config TEXT NOT NULL DEFAULT '{}',              -- secrets are encrypted inside
  last_test_at TEXT, last_test_status TEXT,
  PRIMARY KEY (tenant_id, provider)
);

CREATE TABLE IF NOT EXISTS provider_log (
  id TEXT PRIMARY KEY,
  tenant_id TEXT,
  provider TEXT NOT NULL,
  operation TEXT NOT NULL,
  reference TEXT,
  request TEXT, response TEXT,
  status TEXT NOT NULL,                           -- ok | error | timeout
  duration_ms INTEGER,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS api_keys (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  name TEXT NOT NULL,
  prefix TEXT NOT NULL,
  key_hash TEXT UNIQUE NOT NULL,
  scopes TEXT NOT NULL DEFAULT '["balance","redeem","refund"]',
  created_at TEXT NOT NULL,
  last_used_at TEXT,
  revoked_at TEXT
);

CREATE TABLE IF NOT EXISTS outbox (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  card_id TEXT,
  to_email TEXT NOT NULL,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  send_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued',          -- queued | sent | failed
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_log (
  id TEXT PRIMARY KEY,
  tenant_id TEXT,
  user_id TEXT,
  user_email TEXT,
  action TEXT NOT NULL,
  target TEXT,
  details TEXT,
  ip TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_audit ON audit_log(tenant_id, created_at);
`;

let drv = null;
/** driver: { one(sql, params), all(sql, params), run(sql, params), exec(sql), transaction(fn) } */
export function setDriver(d) {
  drv = d;
  for (const stmt of SCHEMA.split(/;\s*\n/).map((x) => x.trim()).filter(Boolean)) d.exec(stmt);
}
export const one = (sql, ...p) => drv.one(sql, p);
export const all = (sql, ...p) => drv.all(sql, p);
// Bumped on every write so read-heavy results (the dashboard) can be cached until data changes.
export let dataVersion = 0;
export const run = (sql, ...p) => { dataVersion++; return drv.run(sql, p); };

let depth = 0;
/** Run fn inside a write transaction (re-entrant). */
export function tx(fn) {
  if (depth > 0) return fn();
  depth++;
  try { return drv.transaction(fn); } finally { depth--; }
}

export const now = () => new Date().toISOString();
export const json = (s, fallback = null) => { try { return s == null ? fallback : JSON.parse(s); } catch { return fallback; } };
