# DALAL Confirm

A private Next.js workspace for Shopify COD order confirmation. English WhatsApp templates, customer Confirm/Decline replies, Shopify status tags, an audit trail, and durable Postgres jobs. No Flextock integration.

## Current status

Source implementation with offline unit tests. A live database, Shopify app, approved WhatsApp template, and eligible Coexistence onboarding are required for an end-to-end live test. Nothing sends to a customer by default. `LIVE_MODE=false` simulates both provider writes. Test orders remain test orders after live mode is enabled.

## Start locally

Use Node 22 or newer. In PowerShell:

```powershell
npm install
npm run admin:setup
# Edit .env.local with the database connection URL.
npm run db:migrate
npm run dev
```

Open http://localhost:3000. With no setup, the root displays a clearly labelled preview using fictional customers. `/demo` always contains fictional data. Real orders require login. `/login` uses one administrator account, a scrypt password hash, and a mandatory six-digit authenticator code. Add the setup script's secret manually to your authenticator app (SHA-1, 30 seconds). Save that secret in a password manager for recovery. No registration or password recovery endpoint is exposed. Rotating the password hash or MFA secret invalidates existing sessions.

Do not send secrets in chat, commit `.env.local`, or put any secret in a `NEXT_PUBLIC_` variable. The setup script refuses to overwrite existing admin credentials. To deliberately rotate them, remove the `ADMIN_PASSWORD_HASH` setting from `.env.local`, rerun setup, update your authenticator and deployment settings. This also rotates cron and verification secrets, so update those consumers.

## Postgres: Supabase or Neon

Supabase is the default recommendation. This app uses its Postgres database directly, not Supabase Auth or the browser Data API. Neon also works with the same schema and code.

1. Create the project and copy its Postgres connection URL into `DATABASE_URL`.
2. For Supabase on Vercel, use the transaction pooler URL (usually port 6543). Password characters in a URI must be URL-encoded. For Neon, use its pooled URL with TLS enabled.
3. Run `npm run db:migrate`. It applies the SQL in `db/001_initial.sql` transactionally. Running the initial migration again is harmless.
4. Use a server-only database role. Tables live in `confirm_app`, have RLS enabled, and expose no public policies. The migration owner works initially. Before production, provision a dedicated restricted role with access only to this schema and required table/sequence operations; do not enable the schema in Supabase's public Data API. Enable project backups appropriate to your business.

The database stores only the order snapshot needed for the message/dashboard, status, event history, jobs, hashed sessions, and login limits. It does not store full webhook payloads or API tokens. Historical PII retention should be decided before launch; deleting an order row cascades its audit/events/jobs. Session and rate-limit data are cleaned by the worker.

## Connect DALAL Shopify

The store was verified through the connected Codex plugin as `0011y1-ej.myshopify.com`, DALAL, EGP. The COD method observed was `Cash on Delivery (COD)`. Both values are prefilled in `.env.example`.

The Codex plugin's authorization is not a credential for a deployed Next.js app. Create/install a Shopify app for the store with the minimum necessary `read_orders` and `write_orders` permissions and access to protected customer fields needed for phone/address. Create the app through the Dev Dashboard. For an app and store in the same organization, set `SHOPIFY_CLIENT_ID` and `SHOPIFY_CLIENT_SECRET` for client-credentials authentication. For another supported installation flow, provision its token as `SHOPIFY_ACCESS_TOKEN` and keep it refreshed externally. Never copy the plugin's session credentials.

Set `SHOPIFY_STORE_DOMAIN` to the canonical myshopify.com domain, not `bydalal.com`. `SHOPIFY_API_VERSION` defaults to `2026-10`. Subscribe to:

| Topic | HTTPS destination |
| --- | --- |
| `orders/create` | `/api/webhooks/shopify` |
| `orders/updated` | `/api/webhooks/shopify` |
| `orders/cancelled` | `/api/webhooks/shopify` |

The webhook secret is the Shopify app's client secret. Use the matching secret for your chosen subscription mechanism. Delivery signatures are verified over the raw body, and the shop domain is checked. Non-COD orders are ignored. Ineligible numbers, missing addresses/items, and already fulfilled orders are held for review. Local phone numbers are not assigned a country automatically.

Only `confirmation_*` tags owned by this app are changed. Other tags are preserved. A decline does not cancel, refund, or fulfill an order. A cancelled Shopify order stops queued sends. Manual decisions require an audit reason.

## Connect the existing WhatsApp Business number

Onboard the current number using a provider/Meta flow that explicitly supports **Coexistence**. Eligibility must be checked for this actual account/number; it is not guaranteed by this code. Do not delete the Business app account or follow a destructive migration flow. The application implements the Meta Cloud API payload format. A provider must give Cloud API-compatible access or an adapter must be added for that provider's proprietary API.

Set the WhatsApp variables in `.env.example`. Verify that `WHATSAPP_API_VERSION` is supported by your account before launch; the default is `v24.0`. Subscribe the app to messages and status webhooks at `/api/webhooks/whatsapp`. Meta uses the GET challenge with `WHATSAPP_VERIFY_TOKEN`; POST signatures use `WHATSAPP_APP_SECRET`. `WHATSAPP_PHONE_NUMBER_ID` is a numeric API identifier, not the visible phone number.

Submit an English utility template named `dalal_order_confirmation` (or change the environment setting), language `en`, with exactly five numbered body parameters and two **quick-reply** buttons in this order: Confirm, Decline.

```text
Hi! Please confirm your DALAL order {{1}}.

Items: {{2}}
Total including delivery: {{3}}
Shipping address: {{4}}
Phone number: {{5}}

Are these details correct?
```

Supply realistic sample values when submitting the template. Approval/category is determined by Meta. No template approval is claimed here. Collect the required customer opt-in before enabling `WHATSAPP_CONSENT_CONFIRMED=true`. Keep customer consent records in your existing checkout/process. Test using a controlled order and phone number before enabling automatic sends.

Button responses are matched to the order UUID, the customer's phone, and the outbound message ID. Free text is not guessed into a decision. Delivery callbacks advance sent/delivered/read status without allowing delayed callbacks to downgrade read messages.

## Deploy on Vercel

1. Push this project to your own private repository and import it into Vercel.
2. Set the server environment variables; set `APP_URL` to your HTTPS deployment URL. Keep `LIVE_MODE=false`.
3. Run the migration against your production database, configure the webhooks, and sign in.
4. `vercel.json` schedules `/api/jobs` every minute. Vercel supplies `Authorization: Bearer <CRON_SECRET>`. Use a Vercel plan that supports this commercial workload and schedule (normally Pro), or remove the `crons` entry and use a reliable external authenticated scheduler. Immediate `after()` processing is an optimization; scheduled processing is required for reliable recovery. The admin also has a Process queue button.
5. Keep the dashboard private with app login. Platform-wide deployment protection must allow verified Shopify/Meta callbacks and the scheduler through; do not disable the app's signature validation.
6. Test login, duplicate deliveries, COD filtering, confirmation/decline and tag synchronization on controlled test orders. Then set `LIVE_MODE=true` only after credentials, consent and template approval are ready.

Test mode orders cannot automatically become live. Create a fresh controlled order after enabling live mode. Turning live mode off pauses queued work for live orders instead of marking it simulated/completed. Deploy configuration changes while workers are idle; an already accepted provider request cannot be recalled.

## Reliability behavior and launch limitations

- Receipt, order creation and jobs commit in one transaction. Unique receipt and job keys prevent duplicate webhook sends.
- Workers claim jobs with row locks and `SKIP LOCKED`. Tag updates and decisions serialize per order. Tag sync is idempotent and retries with backoff, up to six attempts; failed syncs are visible and manually retryable.
- Sends are not claimed to be exactly once: an HTTP timeout can occur after Meta accepts a message. Ambiguous responses and interrupted send workers require manual review. Explicit send rejections are marked failed. The admin must check provider history before a resend. A database outage after provider acceptance also requires review.
- Unanswered orders stay pending until manually marked No response. Automatic reminders and timeouts are deliberately not enabled.
- Order-update deliveries refresh pending unsent snapshots. Changed details after sending/confirmation require manual review. Source timestamps reject stale updates; cancellation tombstones cover cancellation arriving before creation. Subscribe to all three Shopify topics. Scheduled reconciliation/backfill and app-uninstall handling are not implemented yet; monitor webhook delivery health. Existing historical orders are not imported or messaged.
- Vercel deployment, Postgres integration, MFA login and external provider flows still need live integration testing. Unit tests do not establish production readiness.

## Checks

```powershell
npm test
npm run typecheck
npm run build
```

The pure security/domain tests can run without installing dependencies: `node --test tests/*.test.mjs`. They cover HMAC validation, scrypt, RFC 6238 authenticator vectors, phone normalization, COD filtering, ineligible orders, template summaries and decision parsing.
