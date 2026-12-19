import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { createDodoCheckoutSession, getDodoConfig } from "@/lib/dodo-server";
import { getSupabaseAdmin } from "@/lib/supabase-admin";

/**
 * Starts a Dodo Payments hosted checkout for the one-time 7-day Weekly Pass.
 *
 * POST /api/payments/checkout
 * Authorization: Bearer <Supabase access token of a non-anonymous account>
 *
 * Responds with `{ checkout_url }`; the browser then navigates to it.
 */
export const dynamic = "force-dynamic";

const json = (body: unknown, status: number) =>
  NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });

export async function POST(request: Request) {
  const config = getDodoConfig();
  const admin = getSupabaseAdmin();
  if (!config || !config.webhookKey || !admin) {
    return json(
      {
        error: "checkout_unavailable",
        message: "Weekly Pass checkout isn't available yet. Please try again later.",
      },
      503
    );
  }

  // Server-side kill switch: /api/payments/checkout only works when the
  // admin-controlled app_settings flag is on (the UI also hides the button).
  const { data: flag, error: flagError } = await admin
    .from("app_settings")
    .select("value")
    .eq("key", "pass_checkout_enabled")
    .maybeSingle();
  if (flagError || flag?.value !== true) {
    if (flagError) {
      console.error("[payments/checkout] flag lookup failed:", flagError.message);
    }
    return json(
      {
        error: "checkout_unavailable",
        message: "Weekly Pass checkout isn't available yet. Please try again later.",
      },
      503
    );
  }

  const authHeader = request.headers.get("authorization") ?? "";
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const token = match?.[1]?.trim();
  if (!token) {
    return json(
      {
        error: "not_authenticated",
        message: "Sign in or create an account to get a Weekly Pass.",
      },
      401
    );
  }

  const { data: userData, error: userError } = await admin.auth.getUser(token);
  const user = userData?.user;
  if (userError || !user) {
    return json(
      {
        error: "not_authenticated",
        message: "Your session expired. Sign in again to get a Weekly Pass.",
      },
      401
    );
  }
  if (user.is_anonymous || !user.email) {
    return json(
      {
        error: "account_required",
        message: "Create an account first to buy a Weekly Pass.",
      },
      403
    );
  }

  // One pass at a time: a buyer with an active pass should not accidentally
  // pay for another one from a stale screen.
  const { data: activePass, error: passError } = await admin
    .from("passes")
    .select("expires_at")
    .eq("user_id", user.id)
    .gt("expires_at", new Date().toISOString())
    .order("expires_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (passError) {
    console.error("[payments/checkout] pass lookup failed:", passError.message);
    return json(
      {
        error: "checkout_failed",
        message: "Could not check your pass right now. Please try again.",
      },
      500
    );
  }
  if (activePass) {
    return json(
      {
        error: "pass_already_active",
        message: "Your Weekly Pass is already active on this account.",
      },
      409
    );
  }

  // Public origin the buyer returns to. OpenNext/Workers gives the public
  // URL in request.url; SITE_URL can pin it explicitly if needed.
  const origin = (
    process.env.SITE_URL?.trim() || new URL(request.url).origin
  ).replace(/\/+$/, "");

  // Minilytics revenue attribution: the tracker's first-party cookies.
  const jar = await cookies();

  try {
    const session = await createDodoCheckoutSession(config, {
      userId: user.id,
      email: user.email,
      returnUrl: `${origin}/pass/return`,
      cancelUrl: `${origin}/pass/return?cancelled=1`,
      metadata: {
        ml_visitor_id: jar.get("ml_vid")?.value ?? "",
        ml_session_id: jar.get("ml_sid")?.value ?? "",
      },
    });
    return json({ checkout_url: session.checkout_url }, 200);
  } catch (error) {
    console.error(
      "[payments/checkout] Dodo checkout session failed:",
      error instanceof Error ? error.message : error
    );
    return json(
      {
        error: "checkout_failed",
        message: "Could not open checkout right now. Please try again in a moment.",
      },
      502
    );
  }
}
