/**
 * Server-only Dodo Payments helpers.
 *
 * Never import this module from a client component: it reads the Dodo API
 * key and webhook signing secret. Everything is plain fetch + Web Crypto so
 * it runs on both Node.js and Cloudflare Workers.
 *
 * Docs: https://docs.dodopayments.com/developer-resources/integration-guide
 */

export type DodoEnvironment = "test_mode" | "live_mode";

/** One-time Weekly Pass duration granted for each fulfilled payment. */
export const WEEKLY_PASS_DAYS = 7;

export interface DodoConfig {
  apiKey: string;
  productId: string;
  /** Standard Webhooks signing secret (starts with `whsec_`). */
  webhookKey: string | null;
  environment: DodoEnvironment;
  baseUrl: string;
}

export function getDodoConfig(): DodoConfig | null {
  const apiKey = process.env.DODO_PAYMENTS_API_KEY?.trim();
  const productId = process.env.DODO_PAYMENTS_PRODUCT_ID?.trim();
  if (!apiKey || !productId) return null;

  // Prefixed keys (dodo_test_... / dodo_live_...) tell us the mode. Legacy
  // unprefixed keys fall back to DODO_PAYMENTS_ENVIRONMENT, defaulting to
  // test mode so a misconfigured deployment never charges real cards.
  const envOverride = process.env.DODO_PAYMENTS_ENVIRONMENT?.trim();
  let environment: DodoEnvironment;
  if (envOverride === "live_mode" || envOverride === "test_mode") {
    environment = envOverride;
  } else if (apiKey.startsWith("dodo_live_")) {
    environment = "live_mode";
  } else {
    environment = "test_mode";
  }

  const baseUrl = (
    process.env.DODO_PAYMENTS_API_URL?.trim() ||
    (environment === "live_mode"
      ? "https://live.dodopayments.com"
      : "https://test.dodopayments.com")
  ).replace(/\/+$/, "");

  const webhookKey = process.env.DODO_PAYMENTS_WEBHOOK_KEY?.trim() || null;
  return { apiKey, productId, webhookKey, environment, baseUrl };
}

export interface DodoCheckoutSession {
  session_id: string;
  checkout_url: string;
}

export class DodoApiError extends Error {
  status: number;
  code: string | null;
  constructor(status: number, code: string | null, message: string) {
    super(message);
    this.name = "DodoApiError";
    this.status = status;
    this.code = code;
  }
}

/**
 * Creates a hosted Dodo Payments Checkout Session for one Weekly Pass.
 * The buyer is redirected to `checkout_url`; Dodo sends the signed
 * `payment.succeeded` webhook after payment and carries `metadata` onto the
 * resulting payment so the webhook can identify the account.
 */
export async function createDodoCheckoutSession(
  config: DodoConfig,
  params: {
    userId: string;
    email: string;
    returnUrl: string;
    cancelUrl: string;
    /** Extra metadata (Minilytics attribution); our own keys win on clash. */
    metadata?: Record<string, string>;
  }
): Promise<DodoCheckoutSession> {
  const res = await fetch(`${config.baseUrl}/checkouts`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      product_cart: [{ product_id: config.productId, quantity: 1 }],
      customer: { email: params.email },
      metadata: { ...params.metadata, user_id: params.userId, product: "weekly_pass" },
      return_url: params.returnUrl,
      cancel_url: params.cancelUrl,
      minimal_address: true,
      feature_flags: { redirect_immediately: true },
    }),
  });

  const text = await res.text();
  let body: Record<string, unknown> | null = null;
  try {
    body = text ? (JSON.parse(text) as Record<string, unknown>) : null;
  } catch {
    body = null;
  }

  if (!res.ok) {
    const code = typeof body?.code === "string" ? body.code : null;
    const message =
      typeof body?.message === "string"
        ? body.message
        : `Dodo Payments returned HTTP ${res.status}`;
    throw new DodoApiError(res.status, code, message);
  }

  const checkoutUrl = body?.checkout_url;
  const sessionId = body?.session_id;
  if (typeof checkoutUrl !== "string" || !checkoutUrl || typeof sessionId !== "string") {
    throw new DodoApiError(502, null, "Dodo Payments returned an unexpected response.");
  }
  return { session_id: sessionId, checkout_url: checkoutUrl };
}

function base64ToBytes(value: string): Uint8Array<ArrayBuffer> {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded =
    normalized.length % 4 === 0
      ? normalized
      : normalized + "=".repeat(4 - (normalized.length % 4));
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Verifies a Standard Webhooks signature used by Dodo Payments.
 *
 * Header values: `webhook-id`, `webhook-timestamp`, `webhook-signature`.
 * Signed content: `${id}.${timestamp}.${rawBody}` signed with
 * HMAC-SHA256 using the base64-decoded secret (without the `whsec_` prefix).
 * Rejects stale timestamps (default tolerance 5 minutes) to prevent replays.
 */
export async function verifyDodoWebhookSignature(params: {
  rawBody: string;
  headers: Headers;
  secret: string;
  toleranceSeconds?: number;
  nowMs?: number;
}): Promise<boolean> {
  const { rawBody, headers, secret } = params;
  const toleranceSeconds = params.toleranceSeconds ?? 300;
  const nowMs = params.nowMs ?? Date.now();

  const id = headers.get("webhook-id")?.trim() ?? "";
  const timestamp = headers.get("webhook-timestamp")?.trim() ?? "";
  const signatureHeader = headers.get("webhook-signature")?.trim() ?? "";
  if (!id || !timestamp || !signatureHeader) return false;
  if (!/^\d+$/.test(timestamp)) return false;

  const nowSeconds = Math.floor(nowMs / 1000);
  if (Math.abs(nowSeconds - Number(timestamp)) > toleranceSeconds) return false;

  const encodedSecret = secret.startsWith("whsec_")
    ? secret.slice("whsec_".length)
    : secret;
  if (!encodedSecret) return false;

  const secretBytes = base64ToBytes(encodedSecret);
  const key = await crypto.subtle.importKey(
    "raw",
    secretBytes,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signedContent = `${id}.${timestamp}.${rawBody}`;
  const mac = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(signedContent)
  );
  const expected = bytesToBase64(new Uint8Array(mac));

  for (const part of signatureHeader.split(/\s+/)) {
    const comma = part.indexOf(",");
    if (comma === -1) continue;
    const version = part.slice(0, comma);
    const signature = part.slice(comma + 1);
    if (version === "v1" && constantTimeEqual(signature, expected)) {
      return true;
    }
  }
  return false;
}
