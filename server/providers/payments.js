/**
 * Payment service provider abstraction.
 * `mock` behaves like a PSP test mode (hosted checkout page + webhook). Swap in Mollie / Adyen /
 * Stripe / Buckaroo by implementing createPayment() and verifying their webhook in the route.
 */
import { randomToken } from '../crypto.js';

export const PAYMENT_METHODS = [
  { id: 'ideal', label: 'iDEAL', issuers: ['ABN AMRO', 'ASN Bank', 'bunq', 'ING', 'Knab', 'Rabobank', 'RegioBank', 'Revolut', 'SNS', 'Triodos'] },
  { id: 'card', label: 'Credit card' },
  { id: 'applepay', label: 'Apple Pay' },
  { id: 'paypal', label: 'PayPal' },
  { id: 'bancontact', label: 'Bancontact' },
];

export const mockPsp = {
  name: 'mock',
  async createPayment({ order, method, issuer, returnUrl }) {
    const ref = 'tr_' + randomToken(9);
    const q = new URLSearchParams({ order: order.id, ref, method, issuer: issuer || '', amount: order.total, ret: returnUrl });
    return { ref, checkoutUrl: `/mockpay?${q}` };
  },
};

export const paymentProvider = () => mockPsp;
