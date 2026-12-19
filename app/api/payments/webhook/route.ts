import { NextResponse } from "next/server";
import {
  getDodoConfig,
  verifyDodoWebhookSignature,
  WEEKLY_PASS_DAYS,
} from "@/lib/dodo-server";
import { getSupabaseAdmin } from "@/lib/supabase-admin";

/**
 * Dodo Payments webhook receiver.
 *
 * - Verifies the Standard Webhooks signature over the raw request body.
 * - Fulfills `payment.succeeded` by calling the service_role-only
 *   `fulfill_dodo_pass` RPC, which records the payment id once and grants
 *   (or extends) the 7-day Weekly Pass. Duplicate deliveries are safe.
 * - On a full `refund.succeeded`, calls `revoke_dodo_pass` to take that
 *   payment's days back off the pass.
 * - Returns 5xx on transient database errors so Dodo retries the delivery.
 */
export const dynamic = "force-dynamic";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const json = (body: unknown, status: number) =>
  NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });

function firstString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export async function POST(request: Request) {
  const config = getDodoConfig();
  const admin = getSupabaseAdmin();
  if (!config || !config.webhookKey || !admin) {
    return json({ error: "webhook_not_configured" }, 503);
  }

  const rawBody = await request.text();
  let validSignature = false;
  try {
    validSignature = await verifyDodoWebhookSignature({
      rawBody,
      headers: request.headers,
      secret: config.webhookKey,
    });
  } catch (error) {
    console.error(
      "[payments/webhook] signature check failed:",
      error instanceof Error ? error.message : error
    );
  }
  if (!validSignature) {
    return json({ error: "invalid_signature" }, 401);
  }

  let event: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(rawBody);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return json({ error: "invalid_payload" }, 400);
    }
    event = parsed as Record<string, unknown>;
  } catch {
    return json({ error: "invalid_payload" }, 400);
  }

  const type = firstString(event.type);
  const data =
    event.data && typeof event.data === "object" && !Array.isArray(event.data)
      ? (event.data as Record<string, unknown>)
      : null;

  if (type === "refund.succeeded") {
    // Full refund: take that payment's days back off the pass. Partial
    // refunds keep the pass. Payments we never fulfilled are a no-op.
    const refundedPaymentId = data ? firstString(data.payment_id) : null;
    if (!refundedPaymentId || data?.is_partial === true) {
      return json({ received: true, ignored: true }, 200);
    }
    const { data: revoked, error: revokeError } = await admin.rpc(
      "revoke_dodo_pass",
      { p_payment_id: refundedPaymentId }
    );
    if (revokeError) {
      console.error("[payments/webhook] revoke_dodo_pass failed:", revokeError.message);
      return json({ error: "revoke_failed" }, 500);
    }
    return json({ received: true, revoked }, 200);
  }

  if (type !== "payment.succeeded") {
    // Other events (payment.failed, payment.cancelled, etc.) don't change
    // pass access; acknowledge so Dodo doesn't retry them.
    return json({ received: true, ignored: true }, 200);
  }
  if (!data) return json({ received: true, ignored: true }, 200);

  // Only fulfill payments for this deployment's Weekly Pass product. Payment
  // metadata on our checkout sessions is attached server-side, and this
  // guards against unrelated products on the same Dodo account.
  const cart = Array.isArray(data.product_cart) ? data.product_cart : null;
  if (cart && cart.length > 0) {
    const matchesProduct = cart.some((item) => {
      if (!item || typeof item !== "object" || Array.isArray(item)) return false;
      return (item as Record<string, unknown>).product_id === config.productId;
    });
    if (!matchesProduct) {
      return json({ received: true, ignored: true }, 200);
    }
  }

  const paymentId = firstString(data.payment_id);
  const metadata =
    data.metadata &&
    typeof data.metadata === "object" &&
    !Array.isArray(data.metadata)
      ? (data.metadata as Record<string, unknown>)
      : null;
  const userId = firstString(metadata?.user_id);

  if (!paymentId || !userId || !UUID_RE.test(userId)) {
    // Valid signature but not a checkout we created (or malformed). Ack so
    // Dodo doesn't retry forever; log for debugging.
    console.error(
      "[payments/webhook] payment.succeeded missing payment_id or metadata.user_id"
    );
    return json({ received: true, ignored: true }, 200);
  }

  const sessionId =
    firstString(data.checkout_session_id) ??
    firstString(data.session_id) ??
    firstString(metadata?.checkout_session_id);
  const rawAmount = Number(data.total_amount);
  const amount = Number.isFinite(rawAmount) ? Math.round(rawAmount) : null;
  const currency = firstString(data.currency)?.toUpperCase() ?? null;

  const { data: result, error } = await admin.rpc("fulfill_dodo_pass", {
    p_payment_id: paymentId,
    p_session_id: sessionId,
    p_user_id: userId,
    p_amount: amount,
    p_currency: currency,
    p_days: WEEKLY_PASS_DAYS,
  });

  if (error) {
    console.error("[payments/webhook] fulfill_dodo_pass failed:", error.message);
    return json({ error: "fulfillment_failed" }, 500);
  }

  return json({ received: true, fulfilled: true, result }, 200);
}
