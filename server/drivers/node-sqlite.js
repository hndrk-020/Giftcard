import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { setDriver } from '../db.js';
import { setMasterKey } from '../crypto.js';

export const DATA_DIR = process.env.DATA_DIR || path.resolve('data');

/** Open the local SQLite database and the encryption key (Node runtime). */
export function initNode() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const db = new DatabaseSync(path.join(DATA_DIR, 'giftos.db'));
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  const cache = new Map();
  const st = (sql) => { let s = cache.get(sql); if (!s) { s = db.prepare(sql); cache.set(sql, s); } return s; };
  setDriver({
    one: (sql, p) => st(sql).get(...p),
    all: (sql, p) => st(sql).all(...p),
    run: (sql, p) => st(sql).run(...p),
    exec: (sql) => db.exec(sql),
    transaction(fn) {
      db.exec('BEGIN IMMEDIATE');
      try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
    },
  });
  // Master key: GIFTOS_MASTER_KEY (64 hex chars, from a secret manager) or a generated dev key in data/.
  let hex = process.env.GIFTOS_MASTER_KEY;
  if (!hex) {
    const file = path.join(DATA_DIR, '.master_key');
    if (!fs.existsSync(file)) fs.writeFileSync(file, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
    hex = fs.readFileSync(file, 'utf8').trim();
  }
  setMasterKey(hex);
}
