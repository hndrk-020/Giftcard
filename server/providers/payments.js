/**
 * Payment service provider: Globadyme.
 *
 * mode 'test' (default): a simulated Globadyme hosted checkout at /mockpay plus a completion callback,
 * so the full order → payment → fulfilment flow works without moving money.
 * mode 'live': not connected yet. To go live, implement createPayment() against the Globadyme
 * payments API (create a payment, return its hosted checkout URL) and verify Globadyme's signed
 * webhook in the payment-complete route (server/routes/store.js) before fulfilling an order.
 */
import { randomToken } from '../crypto.js';
import { AppError } from '../services/giftcards.js';

export const PAYMENT_METHODS = [
  { id: 'ideal', label: 'iDEAL', issuers: ['ABN AMRO', 'ASN Bank', 'bunq', 'ING', 'Knab', 'Rabobank', 'RegioBank', 'Revolut', 'SNS', 'Triodos'] },
  { id: 'card', label: 'Credit card' },
  { id: 'applepay', label: 'Apple Pay' },
  { id: 'paypal', label: 'PayPal' },
  { id: 'bancontact', label: 'Bancontact' },
];

export const PSP_NAME = 'globadyme';

export function globadyme({ mode = 'test' } = {}) {
  return {
    name: PSP_NAME,
    mode,
    async createPayment({ order, method, issuer, returnUrl }) {
      if (mode !== 'test') throw new AppError(503, 'Globadyme live payments are not connected yet');
      const ref = 'gd_test_' + randomToken(9);
      const q = new URLSearchParams({ order: order.id, ref, method, issuer: issuer || '', amount: order.total, ret: returnUrl });
      return { ref, checkoutUrl: `/mockpay?${q}` };
    },
  };
}

export const paymentProvider = () => globadyme({ mode: 'test' });
