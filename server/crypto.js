import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './db.js';

// Master key: in production supply GIFTOS_MASTER_KEY (64 hex chars) from a KMS/secret manager.
// In development a key is generated once and kept in data/.master_key.
function loadMasterKey() {
  if (process.env.GIFTOS_MASTER_KEY) return Buffer.from(process.env.GIFTOS_MASTER_KEY, 'hex');
  const file = path.join(DATA_DIR, '.master_key');
  if (!fs.existsSync(file)) fs.writeFileSync(file, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
  return Buffer.from(fs.readFileSync(file, 'utf8').trim(), 'hex');
}
const master = loadMasterKey();
const ENC_KEY = Buffer.from(crypto.hkdfSync('sha256', master, Buffer.alloc(0), 'giftos/enc/v1', 32));
const MAC_KEY = Buffer.from(crypto.hkdfSync('sha256', master, Buffer.alloc(0), 'giftos/mac/v1', 32));

/** AES-256-GCM. Output: v1.<iv>.<tag>.<ciphertext> (base64url). */
export function encrypt(plain) {
  if (plain == null) return null;
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', ENC_KEY, iv);
  const ct = Buffer.concat([c.update(String(plain), 'utf8'), c.final()]);
  return ['v1', iv.toString('base64url'), c.getAuthTag().toString('base64url'), ct.toString('base64url')].join('.');
}
export function decrypt(blob) {
  if (!blob) return null;
  const [v, iv, tag, ct] = blob.split('.');
  if (v !== 'v1') throw new Error('unknown ciphertext version');
  const d = crypto.createDecipheriv('aes-256-gcm', ENC_KEY, Buffer.from(iv, 'base64url'));
  d.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([d.update(Buffer.from(ct, 'base64url')), d.final()]).toString('utf8');
}

/** Keyed hash so codes can be looked up without storing them in plaintext. */
export const hmac = (s) => crypto.createHmac('sha256', MAC_KEY).update(s).digest('hex');
export const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

export const normalizeCode = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
export const formatCode = (c) => normalizeCode(c).replace(/(.{4})(?=.)/g, '$1-');

// Crockford-style alphabet without ambiguous characters (no I, L, O, U, 0, 1).
const ALPHA = '23456789ABCDEFGHJKMNPQRSTVWXYZ';
export function generateCode(len = 16) {
  const out = [];
  while (out.length < len) {
    const b = crypto.randomBytes(len * 2);
    for (const x of b) { if (x < 240 && out.length < len) out.push(ALPHA[x % 30]); }
  }
  return out.join('');
}
export const generatePin = () => String(crypto.randomInt(0, 1e6)).padStart(6, '0');
export const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');
export const newId = (prefix) => `${prefix}_${crypto.randomBytes(9).toString('base64url').replace(/[-_]/g, 'x')}`;

export function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const h = crypto.scryptSync(pw, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString('base64')}$${h.toString('base64')}`;
}
export function verifyPassword(pw, stored) {
  const [alg, salt, h] = String(stored).split('$');
  if (alg !== 'scrypt') return false;
  const calc = crypto.scryptSync(pw, Buffer.from(salt, 'base64'), 64, { N: 16384, r: 8, p: 1 });
  return crypto.timingSafeEqual(calc, Buffer.from(h, 'base64'));
}
export const safeEqual = (a, b) => {
  const A = Buffer.from(String(a)), B = Buffer.from(String(b));
  return A.length === B.length && crypto.timingSafeEqual(A, B);
};
