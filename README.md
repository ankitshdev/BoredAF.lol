# BoredAF — meet strangers nearby or chat with someone random

A mostly no-signup web app for meeting strangers nearby on a warm illustrated map, or matching randomly for a conversation. Free chat works with just a nickname; an optional account (email + password or Google) is how a Weekly Pass and access follow you across browsers.

- **No signup for free chat**: an anonymous Supabase session is created in the background. Nickname + 18+ confirmation only; ticking the box also accepts the privacy policy. Each new browser session gets a fresh random nickname automatically.
- **Optional account**: create an account with email + password or Google OAuth. Signing up from the current browser upgrades the anonymous user in place (same `auth.uid`, so nickname, blocks and reports are kept). Returning users can sign in on any browser or device.
- **People Nearby**: a MapLibre/OpenFreeMap flat map with illustrated avatar pins, realtime updates and "Say Hi" chat requests that queue for busy people.
- **Random Chat**: server-side atomic matchmaking, open to everyone online and free, same-country pairing first.
- **Realtime 1:1 chat**: typing indicator, rate limiting, an idle countdown (chats close after 1 minute of silence, or 3 minutes when either participant has a Weekly Pass), end / report & block.
- **Privacy-first location**: raw coordinates never leave the database; only obfuscated positions, rounded distances and optional coarse region labels are returned by database functions. You accept providing your approximate location while using this app.

Stack: Next.js 16 (App Router, TypeScript, Tailwind CSS v4, Lucide icons, MapLibre GL + OpenFreeMap vector tiles) hosted on Cloudflare Workers via OpenNext, and Supabase (anonymous + email/password + Google OAuth auth, Postgres + PostGIS, Row Level Security, Realtime, pg_cron).

---

## Free vs Weekly Pass

BoredAF's free tier stays generous and needs no account. The one-time **Weekly Pass** sells convenience, visibility and self-expression — never basic access, matching or safety. The v1 pass backend, perks, UI and **Dodo Payments** hosted checkout + verified webhook are implemented. Checkout is switched on per deployment with server-side secrets plus the `app_settings.pass_checkout_enabled` flag; until then passes can be activated through local development tools or server-side admin grants (see status note below).

### Free (no account needed)

| Area | What's included |
| --- | --- |
| Access | Anonymous session, 18+ gate, fresh random nickname each browser session |
| People Nearby | Map with 3 / 10 / 20 / 50 km rings (100 km with a pass), manual "Widen search" button when empty, realtime pins, Say Hi |
| Random Chat | Unlimited matching, same-country first, worldwide fallback |
| Chat | Realtime 1:1, typing indicator, quick stickers, 60 s idle timeout (3 min when either person has a pass) |
| Say Hi | Free limits: 5 per 2 minutes, max 3 pending, 1 minute expiry (pass: 10, 6 pending, 5 minutes) |
| Online count | Live total count of people online in the home header |
| Region labels | Coarse city/country label from obfuscated coordinates when location is on |
| Safety | Report, block, end chat, location obfuscation, privacy & safety page — **always free** |

### Weekly Pass v1 (one-time 7 days; Dodo Payments checkout)

| Perk | What the pass unlocks | Status |
| --- | --- | --- |
| Highlighted presence | Pass badge + subtle highlight on map pins, nearby list, request queue and chat header | Built |
| Wider reach | 100 km nearby ring (free is capped at 50 km) + Region hop to browse anywhere (pan the map and hop, or pick a city) without sharing GPS | Built |
| More Say Hi | Double limits: 5 → 10 requests per 2 minutes, 3 → 6 pending, and 5-minute request expiry instead of 1 minute | Built |
| Longer conversations | 3-minute idle timeout instead of 60 s when either participant has a pass | Built |
| Custom nickname | Pick your own name (free users get generated Adjective+Animal names, enforced server-side); switches back to a random name when the pass expires (pg_cron every minute + `sync_my_nickname()`) | Built |
| Random priority | Waiting pass holders are matched first in `join_random_queue()` (then same country, then longest waiting) | Built |
| Keep chatting | Either side's pass unlocks it; both must accept; kept chats close after 30 min of silence | Built |
| Busy mode | `app_settings.realtime_pass_only`: Realtime only for pass holders, free users poll (chat 2.5 s, app 3 s, Nearby 30 s) | Built |
| Admin dashboard | `/admin` (users in `public.admins` only): live counts, last 7 days of reports with Ban/Unban (`banned_users`, sticks across sessions), busy mode switch | Built |
| Cosmetics | Avatar frames (sunburst, hearts, crown), map pin colours (mint, lilac, sky, butter) and sticker packs (party, chill) | Built |
| Early access | New features before everyone else | Planned |
| Match filters | Same-country only, region/country preference, newly joined first | Deferred until demand |
| Online roster | Expand the home online count into a list of people online | Deferred until demand |
| Chat history / reconnect | Reopen ended conversations or reconnect to the same person | Deferred until demand |

**Always free / never paywalled:** reporting, blocking, location privacy/obfuscation, basic nearby discovery (3 / 10 / 20 / 50 km), random chat, baseline rate limits, 1-minute chats and safety information.

**Not sold:** exact location or distance precision (stalking risk), removing message/request rate limits (spam/harassment risk), server-side longer message retention (the other person didn't consent), forced top ranking/fake boosted slots (pay-to-win + no fake activity), or any safety feature.

**Pricing (planned):** India ₹79–₹99 one-time weekly pass (₹249–₹299 monthly later); global $1.99–$2.99 one-time weekly pass ($6.99–$7.99 monthly later). Payments run through **Dodo Payments** hosted Checkout as Merchant of Record (cards, wallets and UPI where available). Start with a one-time 7-day pass rather than an auto-renewing subscription. Actual prices/currencies live on the Dodo product (optionally with Dodo Localized Pricing), not hard-coded in the app.

### Accounts & pass recovery (how it fits)

- **Free users:** automatic anonymous Supabase `auth.uid`, stored in the browser's `localStorage`. No email or password is asked.
- **Buying a pass:** the user creates an account first (email + password or Google). Email sign-up calls `updateUser({ email, password })` on the current anonymous user; Google sign-up uses `linkIdentity` — both keep the same `auth.uid`, so the existing session row, nickname, blocks and reports are preserved.
- **Switching browser/device:** sign in with the same account (email + password, or Google) and the permanent `auth.uid` — and therefore the pass — is restored. Clearing site data on an *anonymous* free session still creates a new anonymous identity.
- **Email confirmation & password reset:** the account dialog supports confirmation messaging and a “Forgot password?” flow delivered via Supabase Auth email links.
- **Pass backend (built):** `public.passes` (`plan = 'weekly'`, `granted_at`, `expires_at`, `source` in `dev/admin/stripe/promo/dodo`, unique `stripe_session_id`) with RLS read-own and no client writes; `public.pass_payments` (server-only; one row per fulfilled Dodo payment, unique `provider_payment_id`, amount/currency/day metadata) with RLS enabled and no client grants; `public.user_cosmetics` with RLS read-own and no client writes; server-only `public.app_settings`. Perks are computed from `expires_at > now()`: wider radius, 2× Say Hi limits/expiry, 180 s chat idle timeout when either side has a pass, pass badges, and cosmetics masked back to defaults the moment a pass expires. Cosmetic preferences are kept but only effective while a pass is active.
- **Paid activation via Dodo Payments (built):** the account dialog shows **Get Weekly Pass** when `get_my_pass()` reports `checkout_available` (driven by `app_settings.pass_checkout_enabled`, production default `false`; the checkout API also returns 503 while the flag is off or secrets are missing). The signed-in, non-anonymous buyer calls `POST /api/payments/checkout`, which creates a Dodo hosted Checkout Session carrying the buyer's `user_id` in metadata and redirects the browser to it. Dodo sends `payment.succeeded` to `POST /api/payments/webhook`; the route verifies the Standard Webhooks HMAC-SHA256 signature over the raw body, checks the Weekly Pass product and `metadata.user_id`, then calls the `service_role`-only `fulfill_dodo_pass(...)` RPC to record the payment once and grant/extend 7 days of pass access. Retries and replays are idempotent by `provider_payment_id`; the buyer lands on `/pass/return`, which polls for activation. `/api/payments/checkout` refuses anonymous accounts (403), accounts with an active pass (409), and requests while `pass_checkout_enabled` is off (503), and requires the server-only `SUPABASE_SERVICE_ROLE_KEY` plus Dodo secrets. The browser never sees the service role or Dodo keys.
- **Dev/promo activation:** production defaults `app_settings.allow_dev_pass_activation` to `false`; accounts can then only be granted passes through the `service_role`-only `grant_weekly_pass(user_id, days, source)` RPC (which extends from `max(now(), existing expiry)`). Local development's `supabase/seed.sql` flips the dev flag to `true`, exposing `activate_dev_pass()` to non-anonymous accounts (and `expire_dev_pass()` to test expiry). Keep both `allow_dev_pass_activation` and `pass_checkout_enabled` `false` in production until checkout is ready to launch.

**Current implementation status:** email + password signup/sign-in, anonymous-to-account upgrade, Google OAuth, sign-out, password reset, the Weekly Pass v1 schema/RLS/functions, pass perks across Nearby/Say Hi/Chat, cosmetics, account-dialog pass UI, Region hop, Dodo Payments checkout API, signed webhook fulfillment and the `/pass/return` page are implemented. Coverage: `scripts/backend-e2e.mjs` (86 checks), `scripts/payments-e2e.mjs` (28 checks against a local mock Dodo API) and `scripts/ui-smoke.mjs` (browser smoke). **Paid checkout is off by default** — production needs Dodo test/live credentials (product, API key, webhook secret), Worker secrets and `pass_checkout_enabled` enabled (see deployment section).

---

## Quick start (local)

### Prerequisites

- Node.js 20+
- Docker Desktop (running)
- Supabase CLI (`supabase`)
- A modern browser. To test two strangers, use two browser profiles / one normal + one incognito window (or two devices) — sessions are stored in `localStorage`, so tabs in the same profile share one identity.

### 1. Start the local Supabase stack

```bash
supabase start
```

This starts Postgres (with PostGIS), GoTrue auth, PostgREST, Realtime, Storage and Studio in Docker. The first run pulls images and can take a few minutes.

Anonymous sign-ins, email + password, manual linking (for anonymous → Google linking) and the local `/auth/*` redirect URLs are already enabled for local development in `supabase/config.jsonc` (`auth.enable_anonymous_sign_ins: true`, `site_url: http://localhost:3000`). Google OAuth is disabled locally by default until you add credentials (see below).

Apply the migrations:

```bash
supabase db reset
```

The migrations create the schema, PostGIS indexes, RPC functions, RLS policies, the Realtime publication and the pg_cron cleanup job. The seed file creates no fake users, counts or activity; it only enables local development pass activation (`allow_dev_pass_activation = true`) while production migrations default it to `false`.

### 2. Configure environment variables

```bash
cp .env.example .env.local
```

Fill in the values printed by `supabase start` (or `supabase status`):

```env
NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321
NEXT_PUBLIC_SUPABASE_ANON_KEY=<local anon key>
```

That's all for free chat, map, chat and the local dev pass button. The map uses free OpenFreeMap vector tiles with **no API key and no signup**; attribution is kept on the map. Only the **anon / publishable** key belongs in `NEXT_PUBLIC_*`. The `service_role` key must never be placed in a `NEXT_PUBLIC_*` variable or anywhere in the browser bundle.

To test the real checkout routes locally against Dodo test mode (not required for `npm run test:payments`, which uses a mock Dodo API), add server-only values to `.env.local` and set `pass_checkout_enabled` to `true` in local Supabase:

```env
DODO_PAYMENTS_API_KEY=dodo_test_...
DODO_PAYMENTS_PRODUCT_ID=pdt_...
DODO_PAYMENTS_WEBHOOK_KEY=whsec_...
SUPABASE_SERVICE_ROLE_KEY=<local service_role key from `supabase status`>
# optional: DODO_PAYMENTS_ENVIRONMENT=test_mode | live_mode
# optional: DODO_PAYMENTS_API_URL (override API base URL)
# optional: SITE_URL=http://localhost:3000 (pins checkout return/cancel URLs)
```

These are read only by server route handlers (`app/api/payments/*`). `DODO_PAYMENTS_ENVIRONMENT` defaults to `test_mode` unless the key starts with `dodo_live_` or the override says `live_mode`. `.env*` and `.dev.vars*` are gitignored; never commit them.

### 3. Run the app

```bash
npm install
npm run dev
```

Open http://localhost:3000.

### Testing with two devices / browsers

- **Two browsers on the same computer**: open http://localhost:3000 in two different browsers (or one normal + one private window). Grant location permission to both (or use DevTools → Sensors → Location to simulate nearby coordinates, e.g. 52.5200, 13.4050 for one and 52.5300, 13.4050 for the other).
- **Another device on the same network (LAN/Tailscale)**: open `http://<your-computer-ip>:3000`. Next.js dev mode automatically allows this computer's network addresses as dev origins (`allowedDevOrigins` in `next.config.ts`; extra hosts can be added via the `ALLOWED_DEV_ORIGINS` env variable, comma-separated, no scheme/port). The Supabase URL is automatically adapted to the hostname the page was opened from when it points at `localhost`/`127.0.0.1`, so the device can reach the local Supabase stack at the same IP. This only works if the local Supabase ports are reachable on that network interface (Docker publishes them on all interfaces by default). For production the URL is a cloud URL and is used as-is.
- On a real phone, geolocation requires **HTTPS** (or `localhost`); on a plain HTTP LAN IP the browser refuses to share your position. Use DevTools device/location emulation, or deploy to HTTPS (Cloudflare Workers, see below) for real phone GPS testing.

### Backend end-to-end check

With the local stack running and `.env.local` configured:

```bash
node scripts/backend-e2e.mjs
```

The script creates throwaway anonymous users and (for the Weekly Pass section) upgrades one to a throwaway email account, then runs 86 checks across the full backend and security model: session setup, nickname/age validation, location obfuscation, discovery visibility rules, RLS denials (raw locations, non-member messages and requests, passes/cosmetics/settings), chat request → accept, messaging, ending conversations, atomic random matchmaking, blocking and reporting, plus Weekly Pass activation, cosmetics, RLS/grants, 100 km radius cap, expanded Say Hi pending cap and 5-minute expiry, free vs pass 2-minute Say Hi rate limits (5 vs 10), 60 s vs 180 s chat idle timeouts and pass-expiry fallback. Run it again after any SQL change. It expects the local seed's dev activation flag to be on.

### Payments end-to-end check (Dodo Payments)

With the local stack running and `.env.local` configured:

```bash
npm run test:payments
```

The script (`scripts/payments-e2e.mjs`) needs **no Dodo account or internet access to Dodo**: it starts a local mock Dodo Payments API and a throwaway Next.js dev server on port 3117 (using `.next-e2e` so it can run beside `npm run dev`), reads the local `service_role` key via `npx supabase status`, and temporarily flips `app_settings.pass_checkout_enabled` (restored afterwards). Its 28 checks cover: `get_my_pass().checkout_available`, checkout auth (no token, anonymous account, bad token), creating a Dodo Checkout Session (product cart, customer email, `metadata.user_id`, return/cancel URLs), webhook signature rejection (invalid signature, stale timestamp), ignoring `payment.failed` and other products, successful `payment.succeeded` fulfillment, 7-day expiry, `pass_payments` and `passes(dodo)` records, refusing a second checkout while a pass is active, duplicate-webhook idempotency (no double grant/extension), clients being unable to call `fulfill_dodo_pass`, a second paid pass extending from the current expiry, and `/pass/return` rendering. Run it after changing payment routes, `lib/dodo-server.ts`, or pass SQL.

### Browser smoke test (Weekly Pass UI)

With the local stack running and `npm run dev` serving on `http://localhost:3000` (use `localhost`, not `127.0.0.1` — Next dev blocks cross-origin dev resources), run:

```bash
npm run test:ui
```

The script (`scripts/ui-smoke.mjs`) drives an installed Chrome/Edge through `playwright-core` (no browser download; set `CHROME_PATH` if needed). It creates a throwaway email account from an anonymous session, activates the local dev pass, saves cosmetics, checks the home badge/status, the 100 km radius, Region hop with and without GPS, confirms empty Nearby results do not auto-widen the radius, then expires the pass and verifies the UI falls back to free defaults. Local seed `allow_dev_pass_activation` must be `true`.

### Useful local URLs

| Service | URL |
| --- | --- |
| App | http://localhost:3000 |
| Supabase API (Kong) | http://127.0.0.1:54321 |
| Supabase Studio | http://127.0.0.1:54323 |
| Postgres | `postgresql://postgres:postgres@127.0.0.1:54322/postgres` |

Inspect the database directly:

```bash
docker exec supabase_db_rt psql -U postgres -d postgres -c "select * from public.sessions;"
```

> If you reset the database, users from before the reset no longer exist. The app detects stale tokens on load and silently creates a fresh anonymous identity, so no manual browser cleanup is needed.

### Testing accounts locally

- **Email + password** works out of the box: open the account button on the home header (or “Sign in” on the setup/landing page), switch to “Create account”, and use any email. Email confirmations are off locally, so the account activates immediately and keeps the same `auth.uid`.
- **Weekly Pass locally:** after creating/signing into an email account, open the account dialog again. The Weekly Pass panel has a “Try Weekly Pass (dev, 7 days)” button while the local `allow_dev_pass_activation` flag is on; it activates the pass, adds the “Pass” badge and lets you pick an avatar frame, map pin colour and sticker pack. Repeat the flow in a second browser or sign in on a device to see the pass restored with the account.
- **Dodo checkout locally:** add the server-only Dodo + `SUPABASE_SERVICE_ROLE_KEY` variables from step 2 to `.env.local`, set `pass_checkout_enabled` to `true` in local Supabase, and use the account dialog’s **Get Weekly Pass** button with a Dodo test card. Without real Dodo credentials, `npm run test:payments` exercises the same checkout/webhook flow against a local mock Dodo API.
- **Dodo checkout locally (optional):** with the server-only Dodo test credentials from the env section in `.env.local` and `pass_checkout_enabled = true`, the same panel shows **Get Weekly Pass** and redirects to Dodo test-mode hosted checkout. Dodo cannot deliver webhooks to `localhost` without a public tunnel, so for local webhook testing use `npm run test:payments` (mock Dodo API + real local routes/RPCs); for a real test-mode purchase use a tunnel/redeployable environment and configure the webhook URL there.
- **Password reset emails** are captured by the local Inbucket inbox at http://127.0.0.1:54324 (no real email is sent). The reset link returns to `/auth/reset-password`.
- **Google OAuth** needs a Google OAuth web client:
  1. In Google Cloud Console → APIs & Services → Credentials → Create OAuth client ID → Web application, add **Authorized redirect URI** `http://127.0.0.1:54321/auth/v1/callback` (Supabase's callback, not the app URL).
  2. Export `SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID` and `SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET`, set `auth.external.google.enabled` to `true` in `supabase/config.jsonc`, then run `supabase stop && supabase start`.
  3. Click **Continue with Google** in the account dialog. “Create account” links Google to the current anonymous user; “Sign in” signs into an existing Google account.
- All auth redirects go through `/auth/callback` (OAuth PKCE exchange) or `/auth/reset-password` (recovery). Both paths must be allow-listed by Supabase (already configured locally).

---

## Deploying to production (Supabase Cloud + Cloudflare Workers)

The frontend runs on **Cloudflare Workers** via [`@opennextjs/cloudflare`](https://opennext.js.org/cloudflare); Supabase Cloud stays the backend (auth, Postgres + PostGIS, RLS, Realtime, pg_cron). The database layer is unchanged — the browser talks to Supabase directly, so only the hosting target and the Supabase URL/key change.

Why this split:

- The app is almost entirely client-side (map, chat, geolocation), so Workers mostly serves static assets plus a thin Next.js server.
- PostGIS radius search, RLS and `SECURITY DEFINER` functions keep working — none of that exists on D1.
- Static assets are free and unmetered on Workers; the Workers Free plan (100k requests/day) is enough to launch.

### 1. Create the Supabase project

1. Create a project at https://supabase.com/dashboard.
2. **Authentication → Sign In / Providers**:
   - Enable **Anonymous sign-ins** (free chat without signup).
   - Enable **Email** (email + password accounts). Choose whether new emails must be confirmed; for production, configure **custom SMTP** (Authentication → Emails/SMTP) so confirmation and password-reset emails are reliable — Supabase's built-in email service has strict rate limits.
   - Enable **Google**: create a Google OAuth web client, add **Authorized redirect URI** `https://<your-project-ref>.supabase.co/auth/v1/callback` (and `http://127.0.0.1:54321/auth/v1/callback` if you also test against the cloud project locally), then paste the client ID and secret into Supabase's Google provider settings. Add `http://localhost:3000` and your production origin as authorized JavaScript origins if Google prompts for them.
   - Enable **Manual linking** (Auth settings) so “Create account → Continue with Google” can link Google to the current anonymous user without changing `auth.uid`.
3. Link the CLI to your project (you need the project ref and database password):

```bash
supabase link --project-ref <your-project-ref>
supabase db push
```

The migrations enable the needed extensions (`pgcrypto`, `postgis`, `pg_cron`), create the tables, functions, RLS policies, Realtime publication entries and the cleanup schedule. On Supabase Cloud, `pg_cron` and `postgis` are available and installing them into the `extensions` schema is supported. If your project restricts extensions, enable `postgis` and `pg_cron` from **Database → Extensions** first and re-run `supabase db push`.

4. In **Project Settings → API**, copy the project URL and the **anon/publishable** key for the build-time `NEXT_PUBLIC_*` values. Never put the `service_role` key in any `NEXT_PUBLIC_*` variable or browser code; the payment routes need it only as the server-side Worker secret `SUPABASE_SERVICE_ROLE_KEY` (see the Dodo Payments step below). Google/OAuth secrets live only in the Supabase dashboard.
5. Leave **Authentication → URL Configuration** for step 4 — it needs the deployed URL plus the `/auth/callback` and `/auth/reset-password` redirect URLs.

### 2. Deploy the Next.js app to Cloudflare Workers

The repo is already configured:

| File | Purpose |
| --- | --- |
| `wrangler.jsonc` | Worker name (`boredaf`), entry `.open-next/worker.js`, static assets, `nodejs_compat` |
| `open-next.config.ts` | OpenNext adapter config (no R2 cache needed — all data is client-side) |
| `public/_headers` | Long-lived caching for `/_next/static/*` |

Prerequisites: a Cloudflare account and a one-time Wrangler login.

```bash
npx wrangler login
```

`NEXT_PUBLIC_*` variables are **inlined at build time**, so they must be set in the shell when building (shell values take precedence over `.env.local`). Use the Supabase Cloud values, not the local ones:

```powershell
# PowerShell
$env:NEXT_PUBLIC_SUPABASE_URL="https://<your-project-ref>.supabase.co"
$env:NEXT_PUBLIC_SUPABASE_ANON_KEY="<your anon key>"
npm run deploy
```

```bash
# bash / zsh
NEXT_PUBLIC_SUPABASE_URL="https://<your-project-ref>.supabase.co" \
NEXT_PUBLIC_SUPABASE_ANON_KEY="<your anon key>" \
npm run deploy
```

`npm run deploy` builds the Next.js app, bundles the Worker into `.open-next/`, and deploys it. The first deploy prints the URL (`https://boredaf.<account-subdomain>.workers.dev`) and creates the Worker in **Workers & Pages**.

To test the exact Workers runtime locally before deploying:

```bash
cp .dev.vars.example .dev.vars   # NEXTJS_ENV only; .env.local supplies the public keys
npm run preview                  # builds, then serves on http://localhost:8787
```

> **Double-check the build:** if `.env.local` still points at `http://127.0.0.1:54321` and you did not export the production values, the deployed bundle will try to reach your local machine. Search the build output or the browser network tab for `supabase.co` after deploying.

#### Custom domain

**Workers & Pages → boredaf → Settings → Domains & Routes → Add custom domain.** Cloudflare provisions HTTPS automatically, which is required for browser geolocation. Rename the Worker in `wrangler.jsonc` (`name` and `services[0].service`) if you want a different `*.workers.dev` subdomain.

#### CI deploys (optional)

Connect the repository in **Workers & Pages → Create → Workers Builds**. Set the build command to `npx opennextjs-cloudflare build`, the deploy command to `npx wrangler deploy`, and add the two `NEXT_PUBLIC_*` variables as build-time environment variables. OpenNext recommends building on Linux; local Windows builds work but WSL is the safer choice for repeatable output.

### 3. Enable Weekly Pass checkout (Dodo Payments)

Checkout is implemented but **off by default**. To take payments:

1. **Dodo Payments dashboard** (https://dodopayments.com/):
   - Create a **one-time product** for the 7-day Weekly Pass and set its price/currency (e.g. USD $2.99, optionally add Dodo Localized Pricing for INR ₹99). Copy the product ID (`pdt_...`).
   - Create an **API key** for the environment you are testing: test-mode keys start with `dodo_test_...`; live keys start with `dodo_live_...`. Copy it once — it is not shown again.
   - Add a **webhook endpoint** pointing at `https://<your-domain>/api/payments/webhook` (for example `https://boredaf.lol/api/payments/webhook`). Subscribe at least to **`payment.succeeded`** (optionally `payment.failed`/`payment.cancelled`; the app acknowledges and ignores them). Copy the webhook signing secret (`whsec_...`).
2. **Store server-only secrets on the Worker** — never in `NEXT_PUBLIC_*`, `wrangler.jsonc` or the browser:

```bash
npx wrangler secret put DODO_PAYMENTS_API_KEY
npx wrangler secret put DODO_PAYMENTS_PRODUCT_ID
npx wrangler secret put DODO_PAYMENTS_WEBHOOK_KEY
npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY   # Supabase project service_role key
# optional:
npx wrangler secret put SITE_URL                    # e.g. https://boredaf.lol; pins checkout return/cancel URLs
npx wrangler secret put DODO_PAYMENTS_ENVIRONMENT   # "test_mode" (default for non-live keys) or "live_mode"
```

`DODO_PAYMENTS_ENVIRONMENT` is inferred from the key prefix (`dodo_live_` → live, otherwise test mode), so a misconfigured deployment stays in test mode unless explicitly set. `SITE_URL` is optional; without it the checkout return URL uses the request's public origin. `SUPABASE_SERVICE_ROLE_KEY` is used only by server route handlers (verifying Supabase access tokens and calling the `service_role`-only `fulfill_dodo_pass` RPC); it is never sent to the browser. Redeploy after changing build-time code (`npm run deploy`); Worker secrets apply without rebuilding the bundle.

3. **Verify in test mode first.** With test-mode secrets in place, set `app_settings.pass_checkout_enabled = true`, sign in with a real email account (anonymous users cannot buy), open the account dialog → **Get Weekly Pass**, complete Dodo's test checkout, and confirm:
   - Dodo redirects back to `https://<your-domain>/pass/return`, which shows “Weekly Pass is active”.
   - Dodo's webhook delivery to `/api/payments/webhook` returns `200` and shows `payment.succeeded` fulfilled.
   - `public.pass_payments` has one row for the payment and `public.passes` has a `source = 'dodo'` row ~7 days out.

```sql
-- Turn checkout on (required for both the buy button and POST /api/payments/checkout; default is false)
update public.app_settings
set value = 'true'::jsonb
where key = 'pass_checkout_enabled';

-- Panic switch: hides the button and makes /api/payments/checkout return 503
update public.app_settings
set value = 'false'::jsonb
where key = 'pass_checkout_enabled';
```

Switch to live mode by replacing the Dodo API key/product/webhook secret with live values (the webhook endpoint can stay the same or be a separate live endpoint). Keep `allow_dev_pass_activation = false` in production. Checkout flow summary:

- `POST /api/payments/checkout` — checks the caller's Bearer token with Supabase Auth, rejects anonymous accounts (403) and accounts with an active pass (409), creates a Dodo Checkout Session (`metadata: { user_id }`, customer email, `return_url`, `cancel_url`) and returns `{ checkout_url }`.
- `POST /api/payments/webhook` — verifies the Standard Webhooks HMAC-SHA256 signature over the raw body (5-minute timestamp tolerance), filters to `payment.succeeded` for this product, then calls the `service_role`-only `fulfill_dodo_pass` RPC. Duplicate deliveries are idempotent via the unique payment id; transient DB failures return 500 so Dodo retries.
- `/pass/return` — posts no data; polls `get_my_pass` for up to ~24 s after the redirect, then shows active/cancelled/failed/timeout states.

### 4. Point Supabase at the deployed URL

Once the Worker URL is known (e.g. `https://boredaf.<account-subdomain>.workers.dev` or your custom domain), open **Authentication → URL Configuration**:

- **Site URL:** the deployed URL.
- **Redirect URLs:** add exact entries for OAuth and password recovery:
  - `https://<your-domain>/auth/callback`
  - `https://<your-domain>/auth/reset-password`
  - for local dev against the same project: `http://localhost:3000/auth/callback` and `http://localhost:3000/auth/reset-password`

These are required for Google OAuth and password-reset email links. Anonymous sessions themselves work from any origin. If Google sign-in returns `redirect_uri_mismatch`, re-check that Google Cloud has `https://<your-project-ref>.supabase.co/auth/v1/callback` (Supabase's URL) rather than the Worker URL.

### 5. Post-deploy checks

1. Open the site over HTTPS and grant location permission — geolocation is blocked on plain HTTP.
2. Confirm the browser connects to `https://<ref>.supabase.co` (Realtime WebSocket included), not `127.0.0.1`.
3. Open two browsers/profiles and verify Say Hi, random matching and chat still work end-to-end.
4. Re-run `node scripts/backend-e2e.mjs` against the cloud project if you want a full backend check (it uses the URL/key from `.env.local`, so point that at the cloud project or pass the values explicitly).
5. With payments enabled, complete one Dodo test-mode purchase and confirm the webhook delivery in the Dodo dashboard plus the `pass_payments`/`passes` rows.

### Cloudflare notes

- **Free plan:** 100k Worker requests/day, 10 ms CPU per invocation, static assets free and unmetered. Paid is $5/month (10M requests, 30M CPU-ms) and is the sensible upgrade once traffic grows.
- **Cache Components:** disabled in `next.config.ts`. `@opennextjs/cloudflare` does not support Next.js 16 Cache Components yet — with them enabled the Worker hangs on `/` (Workers `setTimeout`) and returns 500. Nothing in this app used `use cache`, so there is no behavior change; re-enable `cacheComponents` + `partialPrefetching` once the adapter supports them.
- **No Node server:** there is no `next start` in production. Use `npm run preview` for a production-like local run and `npm run deploy` for Cloudflare.
- **Secrets:** only `NEXT_PUBLIC_*` values are public. Server-only secrets — `SUPABASE_SERVICE_ROLE_KEY`, `DODO_PAYMENTS_API_KEY`, `DODO_PAYMENTS_PRODUCT_ID`, `DODO_PAYMENTS_WEBHOOK_KEY`, optional `DODO_PAYMENTS_ENVIRONMENT`/`DODO_PAYMENTS_API_URL`/`SITE_URL` — belong in Worker secrets via `npx wrangler secret put <NAME>`, never in `wrangler.jsonc`, `NEXT_PUBLIC_*` or git. Locally keep them in `.env.local`/`.dev.vars` (gitignored).

### Map tiles

The basemap streams vector tiles from [OpenFreeMap](https://openfreemap.org/) (`https://tiles.openfreemap.org/planet`) with glyphs from the same host — free, no API key, no signup. The app restyles them into its own warm palette client-side and keeps the required attribution visible bottom-right. All proximity search happens in PostGIS, never by querying the tile provider. For very high traffic, self-host tiles or switch `MAP_STYLE`'s source URL to another vector tile provider; the map component (`components/nearby-map.tsx`) is the single place to change it.

MapLibre GL v6 loads its worker relative to the bundled module URL, which Turbopack rewrites; the worker is copied to `public/maplibre/maplibre-gl-worker.mjs` and pointed at via `setWorkerUrl()` in that component.

### Moderation data

Reports are stored in `public.reports` and are not readable through the Data API. Review them in **Supabase Studio → Table Editor** or the SQL editor with the service role. Blocks, ended conversations and sessions are also visible there. Use the service role only from the dashboard/administrative tooling — never ship it to the browser.

---

## Product rules (the short version)

### Say Hi & the notification queue

- Anyone discoverable can be Say-Hi'd, **even while they are in a conversation**: the request lands in their notification queue instead of being rejected.
- Requests expire **1 minute** after being sent if nobody answers (Weekly Pass requests last **5 minutes**); the sender sees a live "Waiting for …" countdown and can withdraw it ("Never mind").
- Recipients get a queue: one request at a time in a modal with "N of M" + previous/next, auto-opened on arrival. While actively in a conversation they are not interrupted — a toast plus a floating bell shows the count; the bell's arrow jumps straight to the next request.
- Accepting requires both people to be free; accepting while busy shows an error and keeps the request queued. Accepting (or matching randomly) expires all other pending requests involving either person — one conversation at a time.
- Limits: max 5 requests per 2 minutes per sender, max 3 pending at once, one pending request per sender/recipient pair. Weekly Pass holders get 10 per 2 minutes, max 6 pending and 5-minute expiry; free baseline limits still apply as absolute spam caps.

### Random chat

- Open pool: anyone with a fresh, age-confirmed session who is not in a conversation can join or be matched. No toggles.
- **Same country first** when both sessions have a stored `country` (case-insensitive), then the worldwide pool (oldest queue entry first). Setup no longer collects a region, so sessions without a country simply use the worldwide order.
- Pairing is atomic (advisory lock + partial unique index). Queue entries expire after 10 minutes; partners from the last hour are matched last (most recent last), so a lone pair can reconnect at once; blocked pairs never match.
- While waiting, an elapsed timer runs; after 45 s with nobody around you see a "nobody available" screen.

### Conversations

- Realtime 1:1 chat with typing indicator and rate limiting (12 messages / 10 s per sender).
- **Idle timeout**: a conversation with no messages for 60 seconds closes for both participants (live countdown in the chat header; the heartbeat sweep is the server-side backstop). If either participant has an active Weekly Pass, the timeout is 3 minutes for both. The ended view explains why it went quiet.
- End / report / block are in the conversation menu.

### Presence & the online count

- The home header shows a live **total count** of people online. The `online_users()` RPC still returns the total plus up to the five newest people for a future roster card, but the current UI only displays the total.
- **Region labels** ("city if known, else country") appear under names in the nearby list/sheet, request queue and chat header. They prefer optional stored `sessions.country` / `city` fields, then fall back to a keyless reverse geocode (BigDataCloud free tier, cached in `localStorage` on a ~1 km grid) of the person's *obfuscated* coordinates — only when location is on. Setup no longer asks for a region, so in practice labels come from the geocode fallback; people with location off get no label.

### Location & consent

- Using this app IS the consent — you accept providing your approximate location while you use it. A toast says so on first use.
- Stored positions stop being used **10 minutes** after you leave the Nearby screen (discovery requires a location updated within 10 minutes), and are deleted after 24 h regardless.
- Raw coordinates are never exposed: discovery returns positions snapped to a ~110 m grid with a deterministic per-user jitter (±~110 m) and distances rounded to 25 m.

---

## Privacy & security model

### Location protection

- `public.locations` has RLS enabled and **no policies**, so the Data API can never read or write raw coordinates.
- Discovery runs in the `nearby_users(p_lat, p_lng, p_radius_m)` SECURITY DEFINER function. It requires an active, age-confirmed caller session whose heartbeat is fresh (`< 2 min`). The UI starts at the nearest ring (`3 km`) and never widens on its own; when nobody is found it offers a manual **Widen search** button for the next ring (`3 → 10 → 20 → 50 km`, plus `100 km` for Weekly Pass holders). The radius is clamped server-side to 100 m – 50 km free / 100 km with a pass.
- Region hop (Weekly Pass) queries `nearby_users` with the map centre ("Hop to this spot") or a city from `lib/region-hop.ts` and hides the "You" pin; it never changes or shares the stored location. Say Hi still works because nearby presence is enabled, and the sender's own raw coordinates are not required for a seeded city hop.
- Discovery results include pass-supplied fields (`has_pass`, `avatar_frame`, `pin_color`), masked to free defaults whenever `has_pass` is false. Pass look is never trusted from the browser; it comes from `effective_cosmetics()` in the database.
- Only users who are currently discoverable appear: active session with a heartbeat within 90 s, `nearby_enabled = true`, location updated within 10 min.
- Returned positions are rounded to 3 decimal places plus a deterministic per-user jitter of ±0.001° (roughly ±100 m), and distances are rounded to 25 m. Exact coordinates are never returned. The same obfuscation powers the city/country label fallback.
- `update_location` requires a fresh, age-confirmed session (`assert_active_session`) and deletes any stored position when nearby visibility is off.
- Blocked pairs are excluded from each other's discovery in both directions, and cannot send chat requests to each other.

### Access control (RLS)

- **sessions**: read own row, plus the rows of conversation partners and pending chat-request counterparts (needed for nicknames/regions). Insert/update own row only.
- **presence**: own row always; other rows only while discoverable (which is what powers realtime map updates). Only the user's own row can be written.
- **locations**: no policies (server functions only).
- **matches**: read own conversations only; created/ended only via server functions.
- **chat_requests**: read requests you sent or received only; no direct writes (RPC only).
- **match_queue**: read own entry only; no direct writes (RPC only).
- **messages**: read/insert only by conversation participants, and only while the conversation is `active`; sender must equal `auth.uid()`. Messages are immutable to clients.
- **blocks**: read/insert/delete own blocks only.
- **reports**: insert own reports only; no select policy (moderation via service role).
- **passes**: read own rows only (`granted_at`, `expires_at`, `plan`, `source`); no client insert/update/delete. Activation is RPC-only (`activate_dev_pass` for non-anonymous accounts when the server-side dev flag is on; `grant_weekly_pass` and `fulfill_dodo_pass` are `service_role` only).
- **pass_payments**: server-only (RLS enabled, no policies, client grants revoked); readable/writable only by `service_role`, one row per fulfilled Dodo payment, unique `provider_payment_id` enforces webhook idempotency.
- **user_cosmetics**: read own row only; no client writes (`set_my_cosmetics` RPC requires an active pass for non-default choices and keeps saved preferences masked until a pass is active).
- **app_settings**: server-only (no client grants, no RLS policies); stores `allow_dev_pass_activation` and `pass_checkout_enabled`, which production migrations create as `false`.

All mutations with business rules (creating sessions, presence/location updates, chat requests, matchmaking, ending conversations, blocking, reporting) are `SECURITY DEFINER` SQL functions with an explicit `search_path`. The browser never sends user ids it is not allowed to act on.

### Abuse protection

- Chat requests: max 5 per 2 minutes per sender (10 with a Weekly Pass), max 3 pending at a time (6 with a pass), one pending request per sender/recipient pair, requests expire after 1 minute (5 minutes with a pass). Duplicate pending requests and requests to blocked users are rejected.
- Messages: max 12 per 10 seconds per sender (enforced by a database trigger). Message content is 1–2000 characters and cannot be blank.
- Random matchmaking: serialized with a transaction-scoped advisory lock so two calls cannot pair inconsistently; recent partners are ranked last instead of blocked, so with only two people online they re-match immediately; users already in an active conversation cannot queue.
- Idle conversations close after 60 s of silence (180 s when either participant has an active Weekly Pass) via client countdown + heartbeat sweep, so abandoned chats free people up.
- Weekly Pass records expire by timestamp (`expires_at > now()`); renewing extends from `max(now(), existing expiry)`. There is no auto-renewal — each record is a one-time grant.
- Payments: checkout requires the admin-controlled `pass_checkout_enabled` switch, a valid Supabase Bearer token and a non-anonymous account; active-pass accounts are refused (409). Webhooks are only trusted after Standard Webhooks HMAC-SHA256 verification (with a 5-minute timestamp tolerance), and `pass_payments.provider_payment_id` is unique so retries/replays cannot grant twice. No card data reaches the app.
- Nicknames are 2–24 characters, letters/numbers/spaces/`. _ -` only (validated both in the database function and by a table check constraint).

### Retention & cleanup

A pg_cron job (`rt-cleanup-stale-data`) runs `public.cleanup_stale_data()` every 5 minutes:

| Data | Policy |
| --- | --- |
| Pending chat requests past `expires_at` | marked `expired` |
| Random matchmaking queue entries past `expires_at` (10 min) | deleted |
| Sessions idle for more than 12 hours | deactivated (`is_active = false`) |
| Presence of deactivated sessions | `nearby_enabled` and `random_chat_enabled` set to false; locations deleted separately |
| Stored locations older than 24 hours | deleted |
| Messages of conversations ended more than 7 days ago | deleted |
| Ended conversations (`matches`) older than 30 days | deleted |
| Non-pending chat requests older than 7 days | deleted |

In addition, presence/discovery treats users as unavailable immediately when their heartbeat is older than 90 seconds (2 minutes for the caller's own session), even before the cleanup job runs.

---

## Project structure

```
app/
  page.tsx                  Landing
  setup/page.tsx            Quick setup (nickname + 18+ policy acceptance)
  home/page.tsx             Discovery hub: People Nearby, Random Chat, online count
  nearby/page.tsx           Nearby map: geolocation, radius rings, Region hop,
                            realtime pins, pass pins/badges, Say Hi
  random/page.tsx           Random chat queue
  chat/[matchId]/page.tsx   Realtime chat + variable idle countdown + sticker packs
                            + ended state
  safety/page.tsx           Safety & privacy page
  pass/return/page.tsx      Post-checkout landing: polls pass activation, retry/home
  auth/callback/page.tsx    OAuth / identity-link PKCE code exchange
  auth/reset-password/page.tsx  Password recovery code exchange + new password
  api/payments/checkout/route.ts  Auth-gated Dodo Checkout Session creator
  api/payments/webhook/route.ts   Signed Dodo webhook -> fulfill_dodo_pass
components/
  providers.tsx             Auth bootstrap (anonymous + account state), Weekly Pass
                            state/cosmetics, heartbeat, global realtime, toasts,
                            Say Hi queue modal + bell
  auth-dialog.tsx           Create account / sign in / Google OAuth / password reset
                            / account view + Pass panel + sign out
  pass-panel.tsx            Weekly Pass status, Dodo checkout button, dev activation,
                            cosmetics pickers
  pass-badge.tsx            Small Weekly Pass crown badge
  nearby-map.tsx            MapLibre local map, avatar pins with frames/colours and
                            overlap avoidance, radius circle
  avatar.tsx                Illustrated person avatar wrapper (frame-aware)
  person-region.tsx         City/country label with geocode fallback
  ui.tsx                    Design primitives + wordmark
hooks/
  use-geolocation.ts        Geolocation wrapper
lib/
  supabase.ts               Browser Supabase client + local LAN URL adaptation
  supabase-admin.ts         Server-only Supabase admin client (service_role)
  dodo-server.ts            Server-only Dodo API client + webhook signature check
  avatar.ts                 Deterministic SVG person generator + pass frames
  stickers.ts               Sticker packs (classic/party/chill) + helpers
  region-hop.ts             Curated city coordinates for Weekly Pass Region hop
  geo-label.ts              Region labels + keyless reverse-geocode cache
  constants.ts              Shared client timing constants
  types.ts, nickname.ts, format.ts, errors.ts
public/maplibre/            Vendored MapLibre worker (Turbopack workaround)
public/brand/               BoredAF.lol logo/icon/wordmark assets + palette notes
public/_headers             Static asset cache headers for Cloudflare
wrangler.jsonc              Cloudflare Worker config (assets, nodejs_compat)
open-next.config.ts         OpenNext Cloudflare adapter config
.dev.vars.example           Local runtime vars for `npm run preview`
supabase/
  config.jsonc              Local stack config (auth: anonymous + email/password +
                            manual linking + local /auth/* redirect URLs; Google
                            disabled until credentials are supplied)
  migrations/
    20261217000001_extensions.sql    pgcrypto, postgis, pg_cron
    20261217000002_schema.sql        Tables, constraints, indexes (PostGIS GiST, partial unique indexes)
    20261217000003_functions.sql     All RPC / business logic / rate limits / cleanup
    20261217000004_rls.sql           Row Level Security policies + grants
    20261217000005_realtime_cron.sql Realtime publication + 5-minute cleanup schedule
    20261217000006_fix_chat_request_expiry.sql
    20261217000007_chat_request_queue.sql   Busy-recipient queue, 1-minute expiry
    20261217000008_idle_conversation_timeout.sql
    20261217000009_open_random_pool_online_roster.sql
    20261217000010_regions_and_country_preference.sql
    20261217000011_online_roster_shape.sql
    20261217000012_online_roster_coords.sql
    20261217000013_location_consent_policy.sql  Location sharing = participation consent
    20261217000014_region_coords_everywhere.sql  Obfuscated coords in partner + queue RPCs
    20261217000015_nearby_preferred_over_random.sql  Nearby Say Hi wins over queued random
    20261217000016_nearby_include_random_queue.sql   Include free random-queue users on map
    20261217000017_fix_nearby_duplicates.sql         De-dupe users in map + random candidates
    20261217000018_weekly_pass.sql  Pass tables, RLS, helpers, pass perks/RPCs
    20261217000019_dev_expire_pass.sql  Local-only expiry helper for e2e testing
    20261219000020_dodo_pass_payments.sql  Dodo source, pass_payments, fulfill_dodo_pass, checkout flag
  seed.sql                  Enables local dev pass activation (no fake users/data)
scripts/
  backend-e2e.mjs           Backend + security + Weekly Pass end-to-end test script
  payments-e2e.mjs          Dodo checkout/webhook fulfillment test against mock Dodo API
  ui-smoke.mjs              Browser smoke test for the Weekly Pass UI
```

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start the Next.js dev server |
| `npm run build` | Production build |
| `npm start` | Start the production server (local Node only — production runs on Workers) |
| `npm run lint` | ESLint (flat config) |
| `npm run preview` | Build and serve the app in the local Workers runtime (`http://localhost:8787`) |
| `npm run deploy` | Build and deploy the Worker to Cloudflare |
| `npm run upload` | Build and upload a new Worker version without promoting it |
| `npm run cf-typegen` | Generate `cloudflare-env.d.ts` types for Worker bindings |
| `npm run test:backend` | Verify backend + RLS end-to-end against local Supabase |
| `npm run test:payments` | Verify Dodo checkout/webhook fulfillment against local Supabase + mock Dodo API |
| `npm run test:ui` | Browser smoke test for the Weekly Pass UI (needs `npm run dev` running) |

## Known limitations

- Matchmaking is intentionally simple for an MVP: random pairing uses a single advisory lock; a queue that becomes larger than a few hundred concurrent waiters would benefit from a different strategy. The 10-minute queue expiry and 90-second eligibility windows keep the queue small.
- The region-label fallback calls a free keyless reverse-geocoding API (BigDataCloud) from the browser with the *obfuscated* coordinates, cached locally; self-host or drop it if that third-party call is unacceptable.
- Realtime relies on a single browser tab per identity. Multiple tabs in the same browser share the same session; each new tab starts a new browser session with a fresh random nickname, so use one tab at a time.
- Free anonymous identity lives in this browser's `localStorage`. Clearing site data or switching browsers creates a new anonymous user; sign in with an account to keep access across devices. OAuth/password-reset use PKCE, so open email links in the same browser where you started the flow.
- Cleanup depends on pg_cron (available on Supabase Cloud and the local stack). If you disable `pg_cron`, run `select public.cleanup_stale_data();` on a schedule yourself.
- Weekly Pass v1 checkout uses **Dodo Payments** hosted checkout and stays off until Worker secrets are set and `app_settings.pass_checkout_enabled` is turned on. One payment = one 7-day pass (no auto-renewal or subscription UI, and no self-serve refunds — use the Dodo Payments dashboard). Checkout refuses buyers who already have an active pass (409), so a renewal starts after expiry; dev activation remains available only where `allow_dev_pass_activation` is intentionally enabled (local development).
- Region hop is enforced by `nearby_users`: only pass holders can search around an arbitrary point; free users are always searched around their own stored location. The 16 quick-pick cities live in `lib/region-hop.ts`. Pass cosmetic selection and sticker packs are cosmetic only (free-form messages are still allowed), and pass idle timeout uses the partner/idle snapshot returned when chat opens.
