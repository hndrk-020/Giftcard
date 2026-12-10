# GiftOS — white-label gift card platform

A gift card platform you can offer to many brands (Rituals, bol, VVV, …) under their own look and domain:

- **Consumer store** (mobile-first web app, one per brand): buy e-gift cards with a personal message and scheduled delivery, pay (iDEAL, card, Apple Pay, PayPal, Bancontact), check the balance, keep cards in *My cards*, spend in a store (barcode) or online.
- **Back office** for the platform team and for each brand: dashboard, gift cards, orders, issuing cards and adding value, card designs, code pools (CSV upload), ePay connection, merchant API keys, branding editor with a live preview, team and roles, and an audit log.
- **Store terminal**: a browser-based till screen where shop staff look up and redeem cards, including voids.
- **Merchant API** (`/api/v1`) for tills, webshop checkouts and partner systems. Redemptions are idempotent.

The demo store is **Rituals** (`/s/rituals`). **bol** (`/s/bol`) and **VVV** (`/s/vvv`) show the same platform in other brands and in Dutch.

## Run it

Requires Node.js 22.5 or newer. There are no npm dependencies: the database is Node's built-in SQLite.

```bash
npm run seed     # demo tenants, card designs, ~4 months of orders/redemptions
npm start        # http://localhost:3000
```

| URL | What |
|---|---|
| `/` | Platform landing page with all storefronts |
| `/s/rituals` | Rituals gift card store (try it at phone width) |
| `/admin` | Back office & dashboard |
| `/docs` | Merchant API documentation |

Demo logins (also shown as one-click buttons on the sign-in page):

| Role | Email | Password |
|---|---|---|
| Platform admin (all brands) | `admin@giftos.dev` | `demo-admin-2026` |
| Rituals admin | `rituals@giftos.dev` | `rituals-demo-2026` |
| Rituals store staff (terminal only) | `store@rituals.giftos.dev` | `store-demo-2026` |
| bol / VVV admin | `bol@giftos.dev` / `vvv@giftos.dev` | `bol-demo-2026` / `vvv-demo-2026` |

A merchant API key for Rituals is written to `data/demo-api-key.txt` during seeding. `npm run reset` wipes and reseeds the database.

Payments run against a built-in **sandbox PSP**: at checkout you land on a test payment page where you approve or fail the payment.

## Architecture

```
server/
  index.js              HTTP server, static files, security headers, custom-domain → tenant routing
  db.js                 SQLite schema (multi-tenant), transactions
  crypto.js             AES-256-GCM encryption, HMAC lookups, code/PIN generation, scrypt passwords
  services/giftcards.js Card ledger: issue, redeem (partial + idempotent), reverse, add value, orders, fulfilment
  services/stats.js     Dashboard figures
  providers/epay.js     ePay client: retries, auto-reversal on timeout, circuit breaker, call log (simulation mode)
  providers/payments.js Globadyme PSP (test mode built in; live API plugs in here)
  routes/store.js       Public storefront API  /api/store/:slug/…
  routes/admin.js       Back-office API         /api/admin/…   (session auth, roles, tenant scoping)
  routes/merchant.js    Merchant API            /api/v1/…      (API keys with scopes)
public/
  store/                White-label consumer app (themed entirely from tenant config)
  admin/                Back office
  shared/cardart.js     Card artwork generator (6 patterns × brand colours, or uploaded artwork)
  shared/barcode.js     Code 128 barcode for in-store scanning
```

**Multi-tenant and white-label.** Every row belongs to a tenant. A tenant's theme (colours, fonts, corner radius, button style, wordmark, hero copy, selling points, language) drives the whole storefront. Brands edit it themselves under *Branding*, with a live preview. They can also upload a logo, or start from their own website: *Import from your website* reads a public site's colours, fonts (Google Fonts are loaded in the store), corner radius, button style, logo, name, headline, description and contact email, and fills in the form for review before publishing. The card designer offers the same import (bold or light brand colours, or the site's main image as artwork), a *Use store colours* button and an option to put the store logo on the card. The import (`POST /api/admin/brand-scan`) only fetches public http(s) addresses on standard ports, follows at most three redirects, caps sizes and time, and saves nothing by itself. Set `BRAND_SCAN_ALLOW_PRIVATE=1` only for local tests against a site on localhost. Stores are served at `/s/<slug>` or at the root of a custom domain mapped to the tenant.

**Where codes come from**, set per card design:

| Source | How it works |
|---|---|
| Generate | The platform creates 16-character codes (80 bits of randomness, no ambiguous characters) plus a 6-digit PIN. |
| Code pool | Codes uploaded as CSV (`code[,pin][,value]`), for example from a supplier, an old system or physical card stock. Duplicates are rejected, and you get a low-stock alert. |
| ePay | An activated code is bought from ePay at the moment of sale. |

**Ledger.** A card's balance never changes without a transaction record: issue, redeem, top-up, adjust, reversal, void or expire. Redemptions run in a write transaction with a balance guard, so a card cannot go negative or be spent twice.

## Security

These measures were chosen with the Intersolve incident in mind.

- Codes and PINs are encrypted at rest (AES-256-GCM). Lookups use a keyed HMAC, so the database never holds a plaintext code. Set `GIFTOS_MASTER_KEY` (64 hex characters) from a KMS or secret manager in production. Without it, a development key is generated in `data/`.
- PIN check with a lock after 5 wrong attempts, plus per-IP rate limits on balance checks, redemption and login.
- In the back office a code can only be revealed through an explicit action, and every reveal is audit-logged. Codes from bulk issuing are shown once, for download.
- Roles: platform admin, brand admin and store staff (terminal only). Every back-office query is scoped to the tenant.
- API keys are stored as hashes and carry scopes (`balance`, `redeem`, `refund`, `issue`, `pinless`). They can be revoked instantly.
- Redemptions are idempotent (`Idempotency-Key`), and timed-out ePay purchases are reversed automatically.
- Security headers include a strict Content-Security-Policy with no inline scripts.

## Connecting ePay (go-live checklist)

The ePay path works end to end in **simulation** mode: cards on the *Ocean Serenity* design are sourced through the ePay client. To connect the real ePay service:

1. Get these from ePay: terminal ID, retailer ID, API credentials, the client certificate and the product catalogue (an EAN per product or denomination).
2. Implement `transport()` in `server/providers/epay.js` for `sandbox` and `live` according to ePay's message spec (signing, response codes). Retries, timeout reversal, the circuit breaker, logging with secret redaction and idempotent references are already in place.
3. In the back office under **ePay & API**, enter the credentials and switch the mode to *ePay test*, then *Production*. Set the EAN on each ePay-backed design.

## Walkthrough and public demo

`/tour` is a 3-minute automatic walkthrough. It drives the real store (in a phone frame) and the back office (in a browser frame): it buys a card with the test bank, spends part of it online, redeems the rest at the store terminal, and then tours the dashboard, card designs, code pools, ePay, branding and the multi-brand view. Use ← → and the space bar to step through it, or add `#7` to the URL to start at step 7.

The public demo runs with `DEMO_MODE=1 PROFILE=public`:
- It uses fictional brands: Maison Lumea, Kado Kompas and Stadsbon.
- Settings that would change the demo for other visitors are read-only.
- Stores show a demo banner.
- Data is refreshed every day.

Try it locally:

```bash
npm run demo
```

### On Cloudflare Workers

`worker/index.js` runs the same app on Cloudflare:
- The API runs inside one SQLite-backed Durable Object.
- The pages from `public/` are bundled into the Worker by `worker/build-assets.mjs`.
- `DEMO_SCALE` in `wrangler.jsonc` sets the size of the demo data. `1` is the full dataset and needs the Workers Paid plan: one seed writes ~525k rows. On the Workers Free plan (5M rows read and 100k written per day per account) use `0.05`.
- Dashboard results are cached until data changes.
- Each UTC day gets a fresh database, which a cron trigger seeds at 00:07 UTC.

Deploy:

```bash
npx wrangler secret put GIFTOS_MASTER_KEY   # 64 hex chars: openssl rand -hex 32
npm run deploy
```

To serve it on your own domain, add a Custom Domain to the `giftos-demo` Worker. That domain's zone must be in the same Cloudflare account.

## Before production

This is a working platform foundation, not yet a production deployment. Remaining work:

- **Payments:** connect Globadyme live: implement `createPayment()` in `providers/payments.js` against the Globadyme API and verify its signed webhooks before fulfilling orders.
- **Email:** cards are queued in an `outbox` table with scheduled send dates. Connect an email service (Postmark, SES, SendGrid) and run a worker.
- **Scale:** move from SQLite to Postgres and from the in-memory rate limiter to Redis, and run more than one instance behind a load balancer.
- **Accounts:** add password reset and 2FA for back-office users, and optional consumer accounts (today *My cards* lives on the device).
- **Compliance:** privacy statement and terms per brand, retention policy, and an accounting export for the outstanding-balance liability.
- **Testing:** an automated test suite and load tests for peak days (Sinterklaas and Christmas).
