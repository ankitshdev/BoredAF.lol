// End-to-end verification for the Dodo Payments Weekly Pass checkout flow.
//
// Usage:
//   npx supabase start            # local Supabase stack
//   npm run test:payments
//
// What it does (no real Dodo account or network calls needed):
//   1. Starts a local mock Dodo Payments API server.
//   2. Starts a throwaway Next.js dev server on port 3117 (dist dir .next-e2e,
//      so it can run alongside `npm run dev`), wired to local Supabase, the
//      mock Dodo API and a test webhook signing secret.
//   3. Exercises /api/payments/checkout, /api/payments/webhook, signature
//      verification, fulfillment, idempotency, and the /pass/return page.
//
// Local throwaway users/passes are left in the local database, like
// scripts/backend-e2e.mjs. The app_settings flag is restored afterwards.

import { createServer } from "node:http";
import { createHmac, randomUUID } from "node:crypto";
import { execSync, spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

function loadEnv() {
  if (!existsSync(".env.local")) return;
  for (const line of readFileSync(".env.local", "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) {
      process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
    }
  }
}
loadEnv();

const SUPABASE_URL = (
  process.env.NEXT_PUBLIC_SUPABASE_URL || "http://127.0.0.1:54321"
).replace(/\/+$/, "");
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
if (!ANON) {
  throw new Error("NEXT_PUBLIC_SUPABASE_ANON_KEY missing (.env.local).");
}
if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:|\/|$)/i.test(SUPABASE_URL)) {
  throw new Error(
    `test:payments only runs against local Supabase; got ${SUPABASE_URL}`
  );
}

// Always read the local stack's service_role key from the CLI (never from a
// shell env that might point at production, and never print it).
function localServiceRoleKey() {
  let output = "";
  try {
    output = execSync("npx supabase status -o env", {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
  } catch {
    throw new Error(
      "Could not read local Supabase status. Start it with `npx supabase start`."
    );
  }
  const match = output.match(/^SERVICE_ROLE_KEY="?([^"\r\n]+)"?/m);
  if (!match) {
    throw new Error("SERVICE_ROLE_KEY not found in local Supabase status.");
  }
  return match[1].trim();
}
const SERVICE_KEY = localServiceRoleKey();

const APP_PORT = Number(process.env.PAYMENTS_E2E_PORT || 3117);
const BASE = `http://localhost:${APP_PORT}`;
const DODO_KEY = "dodo_test_boredaf_local_e2e";
const DODO_PRODUCT = "pdt_boredaf_weekly_e2e";
const WEBHOOK_SECRET =
  "whsec_" + Buffer.from("boredaf-local-payments-e2e-secret").toString("base64");

let passed = 0;
let failed = 0;
function check(name, condition, extra) {
  if (condition) {
    passed += 1;
    console.log(`  PASS  ${name}`);
  } else {
    failed += 1;
    console.log(
      `  FAIL  ${name}${extra === undefined ? "" : " -> " + JSON.stringify(extra)}`
    );
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function readJson(res) {
  const text = await res.text();
  try {
    return text ? JSON.parse(text) : null;
  } catch {
    return text;
  }
}

async function supabaseFetch(path, { method = "GET", token, body, prefer } = {}) {
  const headers = {
    apikey: ANON,
    Authorization: `Bearer ${token ?? ANON}`,
    "Content-Type": "application/json",
  };
  if (prefer) headers.Prefer = prefer;
  const res = await fetch(`${SUPABASE_URL}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, ok: res.ok, data: await readJson(res) };
}

async function adminRest(method, path, body, prefer) {
  const headers = {
    apikey: SERVICE_KEY,
    Authorization: `Bearer ${SERVICE_KEY}`,
    "Content-Type": "application/json",
  };
  if (prefer) headers.Prefer = prefer;
  const res = await fetch(`${SUPABASE_URL}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, ok: res.ok, data: await readJson(res) };
}

const rpc = (token, name, body = {}) =>
  supabaseFetch(`/rest/v1/rpc/${name}`, { method: "POST", token, body });

async function signupAnonymous() {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/signup`, {
    method: "POST",
    headers: { apikey: ANON, "Content-Type": "application/json" },
    body: "{}",
  });
  const data = await readJson(res);
  if (!res.ok || !data?.access_token) {
    throw new Error(`anonymous signup failed: ${JSON.stringify(data)}`);
  }
  return data;
}

async function upgradeAndSignIn(anonToken, email, password) {
  const update = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    method: "PUT",
    headers: {
      apikey: ANON,
      Authorization: `Bearer ${anonToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ email, password }),
  });
  const updated = await readJson(update);
  if (!update.ok) {
    throw new Error(`account upgrade failed: ${JSON.stringify(updated)}`);
  }
  const signIn = await fetch(
    `${SUPABASE_URL}/auth/v1/token?grant_type=password`,
    {
      method: "POST",
      headers: { apikey: ANON, "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    }
  );
  const session = await readJson(signIn);
  if (!signIn.ok || !session?.access_token) {
    throw new Error(`password sign-in failed: ${JSON.stringify(session)}`);
  }
  return { user: updated, token: session.access_token, session };
}

function signWebhook(secret, id, timestamp, body) {
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  const signature = createHmac("sha256", key)
    .update(`${id}.${timestamp}.${body}`)
    .digest("base64");
  return `v1,${signature}`;
}

async function sendWebhook(event, options = {}) {
  const body = typeof event === "string" ? event : JSON.stringify(event);
  const id = options.id ?? `msg_${randomUUID()}`;
  const timestamp = options.timestamp ?? Math.floor(Date.now() / 1000);
  const signature =
    options.signature ?? signWebhook(WEBHOOK_SECRET, id, timestamp, body);
  const res = await fetch(`${BASE}/api/payments/webhook`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "webhook-id": id,
      "webhook-timestamp": String(timestamp),
      "webhook-signature": signature,
    },
    body,
  });
  return { status: res.status, data: await readJson(res) };
}

function paymentEvent({
  type = "payment.succeeded",
  paymentId = `pay_${randomUUID()}`,
  userId,
  email,
  productId = DODO_PRODUCT,
  amount = 9900,
  currency = "INR",
  sessionId = "cks_e2e_1",
} = {}) {
  return {
    business_id: "bus_local_e2e",
    type,
    timestamp: new Date().toISOString(),
    data: {
      payload_type: "Payment",
      payment_id: paymentId,
      total_amount: amount,
      currency,
      customer: { email },
      product_cart: [{ product_id: productId, quantity: 1 }],
      checkout_session_id: sessionId,
      metadata: { user_id: userId, product: "weekly_pass" },
    },
  };
}

const daysBetween = (fromIso, toIso) =>
  (new Date(toIso).getTime() - new Date(fromIso).getTime()) / 86_400_000;

// --- Mock Dodo Payments API ------------------------------------------------

const dodoRequests = [];
const mockDodo = createServer((req, res) => {
  if (req.method !== "POST" || req.url !== "/checkouts") {
    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ code: "NOT_FOUND", message: "Not found" }));
    return;
  }
  let raw = "";
  req.on("data", (chunk) => {
    raw += chunk;
  });
  req.on("end", () => {
    if (req.headers.authorization !== `Bearer ${DODO_KEY}`) {
      res.writeHead(401, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ code: "UNAUTHORIZED", message: "Bad key" }));
      return;
    }
    let body = null;
    try {
      body = JSON.parse(raw);
    } catch {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ code: "INVALID_BODY", message: "Bad JSON" }));
      return;
    }
    const sessionId = `cks_e2e_${dodoRequests.length + 1}`;
    dodoRequests.push({ body, sessionId });
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify({
        session_id: sessionId,
        checkout_url: `https://test.checkout.dodopayments.com/session/${sessionId}`,
      })
    );
  });
});

await new Promise((resolve, reject) => {
  mockDodo.once("error", reject);
  mockDodo.listen(0, "127.0.0.1", resolve);
});
const mockDodoUrl = `http://127.0.0.1:${mockDodo.address().port}`;

// --- Throwaway Next.js dev server -----------------------------------------

const nextBin = "node_modules/next/dist/bin/next";
let nextLog = "";
const nextChild = spawn(process.execPath, [nextBin, "dev", "-p", String(APP_PORT)], {
  cwd: process.cwd(),
  env: {
    ...process.env,
    NEXT_TELEMETRY_DISABLED: "1",
    NEXT_DIST_DIR: ".next-e2e",
    NEXT_PUBLIC_SUPABASE_URL: SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: ANON,
    SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY,
    DODO_PAYMENTS_API_KEY: DODO_KEY,
    DODO_PAYMENTS_PRODUCT_ID: DODO_PRODUCT,
    DODO_PAYMENTS_WEBHOOK_KEY: WEBHOOK_SECRET,
    DODO_PAYMENTS_API_URL: mockDodoUrl,
    DODO_PAYMENTS_ENVIRONMENT: "test_mode",
    SITE_URL: BASE,
  },
  stdio: ["ignore", "pipe", "pipe"],
});
nextChild.stdout.on("data", (chunk) => {
  nextLog = (nextLog + chunk.toString()).slice(-6000);
});
nextChild.stderr.on("data", (chunk) => {
  nextLog = (nextLog + chunk.toString()).slice(-6000);
});

async function waitForApp(timeoutMs = 180_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (nextChild.exitCode !== null) {
      throw new Error(
        `Next dev exited early (${nextChild.exitCode}):\n${nextLog.slice(-2000)}`
      );
    }
    try {
      const res = await fetch(BASE + "/", { cache: "no-store" });
      if (res.status < 500) return;
    } catch {
      // not listening yet
    }
    await sleep(600);
  }
  throw new Error(`Next dev did not start:\n${nextLog.slice(-2000)}`);
}

async function stopNext() {
  if (!nextChild || nextChild.exitCode !== null) return;
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/pid", String(nextChild.pid), "/T", "/F"], {
      stdio: "ignore",
    });
  } else {
    nextChild.kill("SIGTERM");
  }
  await sleep(500);
}

let previousCheckoutFlag = false;
let flagCaptured = false;

try {
  console.log("Starting throwaway Next.js server:", BASE);
  await waitForApp();
  console.log("Ready.\n");

  // app_settings flag toggle -> get_my_pass().checkout_available
  console.log("1. Checkout availability flag");
  const flagRow = await adminRest(
    "GET",
    "/rest/v1/app_settings?key=eq.pass_checkout_enabled&select=value"
  );
  if (!flagRow.ok || !Array.isArray(flagRow.data) || !flagRow.data.length) {
    throw new Error(
      "app_settings.pass_checkout_enabled missing. Run `npx supabase migration up` first."
    );
  }
  previousCheckoutFlag = flagRow.data[0].value === true;
  flagCaptured = true;
  const setFlag = await adminRest(
    "PATCH",
    "/rest/v1/app_settings?key=eq.pass_checkout_enabled",
    { value: true }
  );
  check("can enable pass_checkout_enabled locally", setFlag.ok, setFlag.status);

  const anon = await signupAnonymous();
  const anonToken = anon.access_token;
  const anonId = anon.user.id;
  let anonPass = await rpc(anonToken, "get_my_pass");
  check(
    "get_my_pass exposes checkout_available when enabled",
    anonPass.ok && anonPass.data?.checkout_available === true,
    anonPass.data
  );

  console.log("\n2. Checkout API auth + validation");
  const noAuth = await fetch(`${BASE}/api/payments/checkout`, {
    method: "POST",
  });
  let noAuthBody = await readJson(noAuth);
  check(
    "checkout without auth -> 401 not_authenticated",
    noAuth.status === 401 && noAuthBody?.error === "not_authenticated",
    { status: noAuth.status, body: noAuthBody }
  );

  const anonCheckout = await fetch(`${BASE}/api/payments/checkout`, {
    method: "POST",
    headers: { Authorization: `Bearer ${anonToken}` },
  });
  const anonCheckoutBody = await readJson(anonCheckout);
  check(
    "anonymous account cannot buy -> 403 account_required",
    anonCheckout.status === 403 && anonCheckoutBody?.error === "account_required",
    { status: anonCheckout.status, body: anonCheckoutBody }
  );

  const badToken = await fetch(`${BASE}/api/payments/checkout`, {
    method: "POST",
    headers: { Authorization: "Bearer not-a-real-token" },
  });
  check("garbage access token rejected -> 401", badToken.status === 401, badToken.status);

  const email = `payments.e2e.${Date.now()}@example.com`;
  const password = "PayE2ePass123!";
  const account = await upgradeAndSignIn(anonToken, email, password);
  check(
    "anonymous user upgraded to a non-anonymous account",
    account.session?.user?.id === anonId &&
      account.user?.is_anonymous === false &&
      account.user?.email === email,
    { id: account.session?.user?.id, anonId, updated: account.user }
  );

  const reqCountBeforeFlagOff = dodoRequests.length;
  await adminRest(
    "PATCH",
    "/rest/v1/app_settings?key=eq.pass_checkout_enabled",
    { value: false }
  );
  const flagOffCheckout = await fetch(`${BASE}/api/payments/checkout`, {
    method: "POST",
    headers: { Authorization: `Bearer ${account.token}` },
  });
  const flagOffBody = await readJson(flagOffCheckout);
  check(
    "checkout refused while pass_checkout_enabled is off -> 503",
    flagOffCheckout.status === 503 &&
      flagOffBody?.error === "checkout_unavailable" &&
      dodoRequests.length === reqCountBeforeFlagOff,
    { status: flagOffCheckout.status, body: flagOffBody }
  );
  await adminRest(
    "PATCH",
    "/rest/v1/app_settings?key=eq.pass_checkout_enabled",
    { value: true }
  );

  const beforeReqCount = dodoRequests.length;
  const checkout = await fetch(`${BASE}/api/payments/checkout`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${account.token}`,
      // Minilytics tracker cookies, sent by the browser on the same domain.
      Cookie: "ml_vid=vid_test_123; ml_sid=sid_test_456",
    },
  });
  const checkoutBody = await readJson(checkout);
  const dodoReq = dodoRequests[beforeReqCount];
  check(
    "checkout for signed-in account -> 200 checkout_url",
    checkout.status === 200 &&
      typeof checkoutBody?.checkout_url === "string" &&
      checkoutBody.checkout_url.includes("test.checkout.dodopayments.com"),
    { status: checkout.status, body: checkoutBody }
  );
  check(
    "Dodo request: product cart has 1 Weekly Pass",
    dodoReq?.body?.product_cart?.length === 1 &&
      dodoReq.body.product_cart[0].product_id === DODO_PRODUCT &&
      dodoReq.body.product_cart[0].quantity === 1,
    dodoReq?.body
  );
  check(
    "Dodo request: customer email + user id metadata + return/cancel URLs",
    dodoReq?.body?.customer?.email === email &&
      dodoReq?.body?.metadata?.user_id === anonId &&
      dodoReq?.body?.metadata?.product === "weekly_pass" &&
      dodoReq?.body?.return_url === `${BASE}/pass/return` &&
      dodoReq?.body?.cancel_url === `${BASE}/pass/return?cancelled=1`,
    dodoReq?.body
  );
  check(
    "Dodo request: Minilytics attribution merged into metadata",
    dodoReq?.body?.metadata?.ml_visitor_id === "vid_test_123" &&
      dodoReq?.body?.metadata?.ml_session_id === "sid_test_456" &&
      dodoReq?.body?.metadata?.user_id === anonId,
    dodoReq?.body?.metadata
  );
  check(
    "Dodo request: immediate redirect + minimal address",
    dodoReq?.body?.feature_flags?.redirect_immediately === true &&
      dodoReq?.body?.minimal_address === true,
    dodoReq?.body
  );

  console.log("\n3. Webhook signature + filtering");
  let passState = await rpc(account.token, "get_my_pass");
  check(
    "pass inactive before any successful payment",
    passState.ok && passState.data?.active === false,
    passState.data
  );

  const payId1 = `pay_e2e_${Date.now()}_1`;
  const validEvent1 = paymentEvent({
    paymentId: payId1,
    userId: anonId,
    email,
    sessionId: "cks_test_session_1",
  });

  const badSig = await sendWebhook(validEvent1, { signature: "v1,invalid" });
  check("webhook with bad signature -> 401", badSig.status === 401, badSig);

  const staleTs = Math.floor(Date.now() / 1000) - 3600;
  const stale = await sendWebhook(validEvent1, { timestamp: staleTs });
  check("webhook with stale timestamp -> 401", stale.status === 401, stale);

  const failedEvent = await sendWebhook({
    ...paymentEvent({ paymentId: `pay_e2e_fail_${Date.now()}`, userId: anonId, email }),
    type: "payment.failed",
  });
  check(
    "payment.failed acknowledged and ignored",
    failedEvent.status === 200 && failedEvent.data?.ignored === true,
    failedEvent
  );

  const otherProduct = await sendWebhook(
    paymentEvent({
      paymentId: `pay_e2e_other_${Date.now()}`,
      userId: anonId,
      email,
      productId: "pdt_some_other_product",
    })
  );
  check(
    "payment for a different product ignored",
    otherProduct.status === 200 && otherProduct.data?.ignored === true,
    otherProduct
  );
  passState = await rpc(account.token, "get_my_pass");
  check("pass still inactive after rejected/ignored webhooks", passState.data?.active === false);

  console.log("\n4. Successful payment fulfillment + idempotency");
  const ok1 = await sendWebhook(validEvent1);
  check(
    "payment.succeeded webhook fulfills pass",
    ok1.status === 200 &&
      ok1.data?.fulfilled === true &&
      ok1.data?.result?.fulfilled === true,
    ok1
  );

  passState = await rpc(account.token, "get_my_pass");
  const firstExpiry = passState.data?.expires_at;
  const daysFromNow = firstExpiry
    ? daysBetween(new Date().toISOString(), firstExpiry)
    : NaN;
  check(
    "pass is active for ~7 days",
    passState.ok &&
      passState.data?.active === true &&
      passState.data?.plan === "weekly" &&
      daysFromNow > 6.98 &&
      daysFromNow < 7.02,
    { active: passState.data?.active, daysFromNow, firstExpiry }
  );

  const payments = await adminRest(
    "GET",
    `/rest/v1/pass_payments?provider_payment_id=eq.${encodeURIComponent(payId1)}&select=*`
  );
  check(
    "pass_payments row recorded with amount, currency, session, days",
    payments.ok &&
      Array.isArray(payments.data) &&
      payments.data.length === 1 &&
      payments.data[0].provider === "dodo" &&
      payments.data[0].user_id === anonId &&
      payments.data[0].amount === 9900 &&
      payments.data[0].currency === "INR" &&
      payments.data[0].provider_session_id === "cks_test_session_1" &&
      payments.data[0].days === 7,
    payments.data
  );

  const passes1 = await adminRest(
    "GET",
    `/rest/v1/passes?user_id=eq.${anonId}&source=eq.dodo&select=id,source,expires_at`
  );
  check(
    "pass recorded with source dodo",
    passes1.ok && Array.isArray(passes1.data) && passes1.data.length === 1 && passes1.data[0].source === "dodo",
    passes1.data
  );

  const reqCountAfterPaid = dodoRequests.length;
  const activeCheckout = await fetch(`${BASE}/api/payments/checkout`, {
    method: "POST",
    headers: { Authorization: `Bearer ${account.token}` },
  });
  const activeCheckoutBody = await readJson(activeCheckout);
  check(
    "checkout refused while pass is active -> 409 pass_already_active",
    activeCheckout.status === 409 &&
      activeCheckoutBody?.error === "pass_already_active" &&
      dodoRequests.length === reqCountAfterPaid,
    { status: activeCheckout.status, body: activeCheckoutBody }
  );

  const replay = await sendWebhook(validEvent1);
  check(
    "duplicate payment.succeeded webhook is idempotent",
    replay.status === 200 &&
      replay.data?.result?.fulfilled === false &&
      replay.data?.result?.already_processed === true,
    replay
  );
  passState = await rpc(account.token, "get_my_pass");
  check(
    "replay did not extend the pass or add rows",
    passState.data?.expires_at === firstExpiry &&
      (await adminRest(
        "GET",
        `/rest/v1/pass_payments?provider_payment_id=eq.${encodeURIComponent(payId1)}&select=id`
      )).data?.length === 1 &&
      (await adminRest("GET", `/rest/v1/passes?user_id=eq.${anonId}&source=eq.dodo&select=id`))
        .data?.length === 1,
    { before: firstExpiry, after: passState.data?.expires_at }
  );

  const clientFulfill = await rpc(account.token, "fulfill_dodo_pass", {
    p_payment_id: "pay_client_should_not_work",
    p_session_id: null,
    p_user_id: anonId,
    p_amount: 1,
    p_currency: "INR",
    p_days: 365,
  });
  check(
    "clients cannot call fulfill_dodo_pass",
    !clientFulfill.ok && clientFulfill.status >= 400,
    { status: clientFulfill.status }
  );

  const payId2 = `pay_e2e_${Date.now()}_2`;
  const ok2 = await sendWebhook(
    paymentEvent({ paymentId: payId2, userId: anonId, email, sessionId: "cks_test_session_2" })
  );
  passState = await rpc(account.token, "get_my_pass");
  const secondExpiry = passState.data?.expires_at;
  const extensionDays = daysBetween(firstExpiry, secondExpiry);
  check(
    "a second paid pass extends from the existing expiry by 7 days",
    ok2.data?.result?.fulfilled === true &&
      extensionDays > 6.999 &&
      extensionDays < 7.001,
    { extensionDays, firstExpiry, secondExpiry }
  );

  const badUser = await sendWebhook(
    paymentEvent({ paymentId: `pay_e2e_baduser_${Date.now()}`, userId: "not-a-uuid", email })
  );
  check(
    "valid payment without a real user_id metadata is ignored",
    badUser.status === 200 && badUser.data?.ignored === true,
    badUser
  );

  console.log("\n5. Return page");
  const returnPage = await fetch(`${BASE}/pass/return`);
  const returnHtml = await returnPage.text();
  check(
    "/pass/return renders for returning buyers",
    returnPage.status === 200 && /BoredAF/.test(returnHtml),
    returnPage.status
  );
  const cancelPage = await fetch(`${BASE}/pass/return?cancelled=1`);
  check("/pass/return?cancelled=1 renders", cancelPage.status === 200, cancelPage.status);
} catch (error) {
  failed += 1;
  console.error("\nTest run aborted:", error instanceof Error ? error.message : error);
  if (nextLog) console.error("Next log tail:\n" + nextLog.slice(-1500));
} finally {
  if (flagCaptured) {
    await adminRest("PATCH", "/rest/v1/app_settings?key=eq.pass_checkout_enabled", {
      value: previousCheckoutFlag,
    }).catch(() => {});
  }
  await stopNext();
  await new Promise((resolve) => mockDodo.close(resolve));
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
