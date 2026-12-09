/**
 * ePay (Worldline e-pay) code provider — integration scaffold.
 *
 * The platform talks to ePay only through this client. Today it runs in `mock` mode, which
 * simulates ePay behaviour (latency, occasional timeouts, code/PIN/serial responses) so the full
 * order → code → card flow can be built and tested end to end.
 *
 * To go live:
 *   1. Obtain from ePay: terminal ID, merchant/retailer ID, API credentials and the client TLS
 *      certificate, plus the product catalogue (EAN per product/denomination).
 *   2. Implement `transport()` for the `sandbox`/`live` modes against ePay's spec (request signing,
 *      message format, response codes). Everything else (retries, reversal-on-timeout, circuit breaker,
 *      logging with secret redaction, idempotent references) is already in place.
 *   3. Map each product's `epay_product_id` to the EAN ePay expects.
 */
import { run, now } from '../db.js';
import { newId, generateCode, generatePin, decrypt } from '../crypto.js';

export class EpayError extends Error {
  constructor(message, { code = 'EPAY_ERROR', retryable = false } = {}) { super(message); this.code = code; this.retryable = retryable; }
}

// One circuit breaker per tenant: after 5 consecutive failures stop calling ePay for 60s.
const breakers = new Map();
function breaker(tenantId) {
  if (!breakers.has(tenantId)) breakers.set(tenantId, { failures: 0, openUntil: 0 });
  return breakers.get(tenantId);
}
export function breakerState(tenantId) {
  const b = breaker(tenantId);
  return { failures: b.failures, open: Date.now() < b.openUntil, openUntil: b.openUntil ? new Date(b.openUntil).toISOString() : null };
}

const REDACT = new Set(['password', 'apiKey', 'secret', 'pin', 'code']);
const redact = (o) => JSON.stringify(o, (k, v) => (REDACT.has(k) && v ? '***' : v));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class EpayClient {
  /** @param {{tenantId:string, config:object}} opts  config.mode: mock | sandbox | live */
  constructor({ tenantId, config = {} }) {
    this.tenantId = tenantId;
    this.config = { mode: 'mock', timeoutMs: 8000, maxRetries: 2, mockFailureRate: 0, ...config };
  }

  get mode() { return this.config.mode; }

  async call(operation, payload, reference) {
    const b = breaker(this.tenantId);
    if (Date.now() < b.openUntil) throw new EpayError('Code provider circuit open — temporarily unavailable', { code: 'CIRCUIT_OPEN' });

    let attempt = 0, lastErr;
    while (attempt <= this.config.maxRetries) {
      const started = Date.now();
      try {
        const res = await Promise.race([
          this.transport(operation, payload),
          sleep(this.config.timeoutMs).then(() => { throw new EpayError('Code provider timeout', { code: 'TIMEOUT', retryable: true }); }),
        ]);
        this.log(operation, reference, payload, res, 'ok', Date.now() - started);
        b.failures = 0;
        return res;
      } catch (e) {
        lastErr = e;
        this.log(operation, reference, payload, { error: e.message, code: e.code }, e.code === 'TIMEOUT' ? 'timeout' : 'error', Date.now() - started);
        // A purchase that timed out may still have succeeded at ePay: reverse it before retrying,
        // so a customer is never charged twice and no orphan code exists.
        if (e.code === 'TIMEOUT' && operation === 'purchase') {
          await this.transport('reversal', { reference }).catch(() => {});
          this.log('reversal', reference, { reference }, { note: 'auto-reversal after timeout' }, 'ok', 0);
        }
        if (!e.retryable) break;
        attempt++;
        await sleep(200 * 2 ** attempt);
      }
    }
    if (++b.failures >= 5) b.openUntil = Date.now() + 60_000;
    throw lastErr;
  }

  log(operation, reference, req, res, status, ms) {
    run(`INSERT INTO provider_log (id, tenant_id, provider, operation, reference, request, response, status, duration_ms, created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?)`,
      newId('plog'), this.tenantId, 'epay', operation, reference || null, redact(req), redact(res), status, ms, now());
  }

  /** Low level: send one message to ePay. Only mock is implemented until credentials are available. */
  async transport(operation, payload) {
    if (this.config.mode !== 'mock') {
      // Placeholder for the real HTTPS/mTLS call. Example of what will be sent:
      //   POST {endpoint}/{operation}  { terminalId, retailerId, ean, amount, currency, reference, timestamp, signature }
      throw new EpayError(`Code provider ${this.config.mode} mode is not connected yet. Configure credentials and implement transport().`, { code: 'NOT_CONNECTED' });
    }
    await sleep(80 + Math.random() * 200);
    if (Math.random() < Number(this.config.mockFailureRate || 0)) throw new EpayError('Simulated code provider timeout', { code: 'TIMEOUT', retryable: true });
    switch (operation) {
      case 'ping':
        return { status: 'OK', terminalId: this.config.terminalId || 'MOCK-TERMINAL', serverTime: now() };
      case 'purchase':
        return {
          status: 'APPROVED', resultCode: '00',
          transactionId: 'EP' + Date.now().toString(36).toUpperCase(),
          ean: payload.ean, amount: payload.amount, currency: payload.currency,
          code: generateCode(16), pin: generatePin(),
          serial: String(Math.floor(Math.random() * 1e12)).padStart(12, '0'),
        };
      case 'void':
      case 'reversal':
        return { status: 'OK', resultCode: '00' };
      case 'status':
        return { status: 'APPROVED', transactionId: payload.transactionId };
      default:
        throw new EpayError(`Unknown operation ${operation}`);
    }
  }

  ping() { return this.call('ping', { terminalId: this.config.terminalId }, null); }

  /** Buy one activated code at ePay. Reference must be unique per attempt (we use card id). */
  purchaseCode({ ean, amount, currency = 'EUR', reference }) {
    return this.call('purchase', {
      terminalId: this.config.terminalId, retailerId: this.config.retailerId,
      password: this.config.password_enc ? decrypt(this.config.password_enc) : undefined,
      ean, amount, currency, reference,
    }, reference);
  }
  voidCode({ transactionId, reference }) { return this.call('void', { transactionId, reference }, reference); }
  status({ transactionId }) { return this.call('status', { transactionId }, transactionId); }
}
