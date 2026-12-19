"use client";

import { useState } from "react";
import Link from "next/link";
import { Check, Crown } from "lucide-react";
import { useAppState } from "@/components/providers";
import { Avatar } from "@/components/avatar";
import { Button } from "@/components/ui";
import { friendlyError } from "@/lib/errors";
import { getSupabase } from "@/lib/supabase";
import { STICKER_PACKS } from "@/lib/stickers";
import {
  FREE_COSMETICS,
  type AvatarFrame,
  type Cosmetics,
  type PinColor,
  type StickerPack,
} from "@/lib/types";

const PERKS = [
  "100 km reach + Region hop on Nearby",
  "2× Say Hi limits with 5-minute expiry",
  "3-minute chat idle timeout",
  "Pick your own nickname",
  "Priority matching + Keep chatting in Random",
  "Avatar frames, pin colours & sticker packs",
] as const;

const FRAME_OPTIONS: ReadonlyArray<{ value: AvatarFrame; label: string }> = [
  { value: "none", label: "None" },
  { value: "sunburst", label: "Sunburst" },
  { value: "hearts", label: "Hearts" },
  { value: "crown", label: "Crown" },
];

const PIN_OPTIONS: ReadonlyArray<{
  value: PinColor;
  label: string;
  swatch: string;
}> = [
  { value: "classic", label: "Classic", swatch: "#fffdf8" },
  { value: "mint", label: "Mint", swatch: "#bff3d4" },
  { value: "lilac", label: "Lilac", swatch: "#c9b8ff" },
  { value: "sky", label: "Sky", swatch: "#9bd7ff" },
  { value: "butter", label: "Butter", swatch: "#ffd166" },
];

const PACK_OPTIONS: ReadonlyArray<{ value: StickerPack; label: string }> = [
  { value: "classic", label: "Classic" },
  { value: "party", label: "Party" },
  { value: "chill", label: "Chill" },
];

function formatPassEnd(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

const optionClass = (selected: boolean) =>
  "inline-flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border-2 px-2 py-1.5 text-[11px] font-bold transition-all active:scale-95 disabled:cursor-not-allowed disabled:opacity-50 " +
  (selected
    ? "border-ink bg-ink text-cream shadow-none"
    : "border-ink/15 bg-paper text-ink-soft hover:border-ink/40 hover:text-ink");

export function PassPanel() {
  const { pass, activateDevPass, setCosmetics, accountEmail, refreshPass } =
    useAppState();
  const [busy, setBusy] = useState(false);
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const active = pass?.active === true;
  const cosmetics = pass?.cosmetics ?? FREE_COSMETICS;

  const handleActivate = async () => {
    if (busy || checkoutBusy) return;
    setBusy(true);
    setError(null);
    try {
      await activateDevPass();
    } catch (err) {
      setError(friendlyError(err, "Could not activate the pass."));
    } finally {
      setBusy(false);
    }
  };

  const handleBuyPass = async () => {
    if (checkoutBusy || busy) return;
    setCheckoutBusy(true);
    setError(null);
    try {
      const supabase = getSupabase();
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session) {
        throw new Error("Sign in or create an account to get a Weekly Pass.");
      }
      const res = await fetch("/api/payments/checkout", {
        method: "POST",
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      type CheckoutBody = { checkout_url?: unknown; message?: unknown };
      let body: CheckoutBody | null = null;
      try {
        body = (await res.json()) as CheckoutBody;
      } catch {
        body = null;
      }
      if (!res.ok) {
        if (res.status === 409) await refreshPass();
        throw new Error(
          typeof body?.message === "string" && body.message
            ? body.message
            : "Could not open checkout. Please try again."
        );
      }
      if (typeof body?.checkout_url !== "string" || !body.checkout_url) {
        throw new Error("Checkout did not return a payment link. Please try again.");
      }
      // Navigate to Dodo Payments hosted checkout. On success Dodo returns
      // to /pass/return and its signed webhook activates the pass.
      window.location.assign(body.checkout_url);
    } catch (err) {
      setError(
        friendlyError(
          err instanceof Error ? err : new Error("Could not open checkout."),
          "Could not open checkout. Please try again."
        )
      );
      setCheckoutBusy(false);
    }
  };

  const handleCosmetic = async (patch: Partial<Cosmetics>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await setCosmetics(patch);
    } catch (err) {
      setError(friendlyError(err, "Could not save that look."));
    } finally {
      setBusy(false);
    }
  };

  if (!pass) {
    return (
      <section className="rounded-2xl border-2 border-ink bg-cream/60 p-4">
        <p className="text-xs font-semibold text-ink-soft">
          Checking your Weekly Pass…
        </p>
      </section>
    );
  }

  return (
    <section className="rounded-2xl border-2 border-ink bg-cream/60 p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border-2 border-ink bg-butter text-ink shadow-lift">
            <Crown size={16} />
          </span>
          <div>
            <p className="text-sm font-extrabold text-ink">Weekly Pass</p>
            <p className="text-[11px] font-semibold text-ink-soft">
              {active ? "Active on this account" : "One-time 7-day pass"}
            </p>
          </div>
        </div>
        {active && pass.expires_at && (
          <span className="shrink-0 rounded-lg border-2 border-ink bg-paper px-2 py-1 text-[10px] font-bold text-ink shadow-lift">
            ends {formatPassEnd(pass.expires_at)}
          </span>
        )}
      </div>

      {active ? (
        <>
          <p className="mt-3 text-xs leading-relaxed text-ink-soft">
            Perks apply to your chats until{" "}
            <span className="font-bold text-ink">
              {formatPassEnd(pass.expires_at)}
            </span>
            . After that, extras fall back to the free defaults.
          </p>

          <div className="mt-4 flex flex-col gap-3.5">
            <div>
              <div className="mb-2 flex items-center gap-2.5">
                <Avatar
                  nickname={accountEmail ?? "You"}
                  seed={accountEmail ?? "you"}
                  frame={cosmetics.avatar_frame}
                  size="md"
                />
                <div>
                  <p className="text-xs font-bold text-ink">Avatar frame</p>
                  <p className="text-[11px] text-ink-soft">
                    Shows around your face on the map, lists and chats.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {FRAME_OPTIONS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    disabled={busy}
                    aria-pressed={cosmetics.avatar_frame === option.value}
                    onClick={() =>
                      void handleCosmetic({ avatar_frame: option.value })
                    }
                    className={optionClass(
                      cosmetics.avatar_frame === option.value
                    )}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <p className="text-xs font-bold text-ink">Map pin colour</p>
              <p className="mb-2 text-[11px] text-ink-soft">
                Tints your avatar pin on Nearby.
              </p>
              <div className="flex flex-wrap gap-1.5">
                {PIN_OPTIONS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    disabled={busy}
                    aria-pressed={cosmetics.pin_color === option.value}
                    onClick={() => void handleCosmetic({ pin_color: option.value })}
                    className={optionClass(cosmetics.pin_color === option.value)}
                  >
                    <span
                      aria-hidden="true"
                      className="h-3 w-3 rounded-full border border-current"
                      style={{ background: option.swatch }}
                    />
                    {option.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <p className="text-xs font-bold text-ink">Sticker pack</p>
              <p className="mb-2 text-[11px] text-ink-soft">
                Quick stickers in your chat composer.
              </p>
              <div className="flex flex-wrap gap-1.5">
                {PACK_OPTIONS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    disabled={busy}
                    aria-pressed={cosmetics.sticker_pack === option.value}
                    onClick={() =>
                      void handleCosmetic({ sticker_pack: option.value })
                    }
                    className={optionClass(
                      cosmetics.sticker_pack === option.value
                    )}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
              <p
                aria-hidden="true"
                className="mt-1.5 text-base leading-none tracking-wide"
              >
                {STICKER_PACKS[cosmetics.sticker_pack]
                  .slice(0, 6)
                  .map((sticker) => sticker.emoji)
                  .join(" ")}
              </p>
            </div>
          </div>
        </>
      ) : (
        <>
          <ul className="mt-3 grid gap-1.5 text-xs text-ink-soft">
            {PERKS.map((perk) => (
              <li key={perk} className="flex items-start gap-1.5">
                <Check
                  size={13}
                  strokeWidth={3}
                  className="mt-0.5 shrink-0 text-ink"
                  aria-hidden="true"
                />
                <span>{perk}</span>
              </li>
            ))}
          </ul>

          {pass.checkout_available && (
            <div className="mt-4 flex flex-col gap-2">
              <Button
                className="w-full"
                loading={checkoutBusy}
                disabled={busy}
                onClick={() => void handleBuyPass()}
                data-ml-goal="checkout_click"
                data-ml-goal-plan="weekly_pass"
              >
                {!checkoutBusy && <Crown size={15} />}
                Get Weekly Pass
              </Button>
              <p className="text-[11px] leading-relaxed text-ink-soft/80">
                One-time payment for 7 days. Secure checkout by Dodo Payments
                opens in this window; UPI, cards and wallets supported. By
                buying you agree to the{" "}
                <Link href="/terms" className="underline underline-offset-2">
                  Terms
                </Link>{" "}
                and{" "}
                <Link href="/refunds" className="underline underline-offset-2">
                  Refund Policy
                </Link>{" "}
                (full refund within 48 hours).
              </p>
            </div>
          )}

          {pass.dev_activation_available && (
            <div className="mt-4 flex flex-col gap-2">
              <Button
                variant={pass.checkout_available ? "secondary" : "primary"}
                className="w-full"
                loading={busy}
                disabled={checkoutBusy}
                onClick={() => void handleActivate()}
              >
                {!busy && <Crown size={15} />}
                Try Weekly Pass (dev, 7 days)
              </Button>
              <p className="text-[11px] leading-relaxed text-ink-soft/80">
                Payments aren&apos;t enabled yet. This local test button appears
                only while the server&apos;s dev switch is on.
              </p>
            </div>
          )}

          {!pass.checkout_available && !pass.dev_activation_available && (
            <p className="mt-3 rounded-xl border-2 border-dashed border-ink/15 bg-paper px-3 py-2 text-[11px] leading-relaxed text-ink-soft">
              Pass checkout opens soon. Until then a Weekly Pass can be granted
              to this account server-side.
            </p>
          )}
        </>
      )}

      {error && (
        <p
          role="alert"
          className="mt-3 rounded-xl border-2 border-red-500 bg-red-50 px-3 py-2 text-xs font-medium text-red-700"
        >
          {error}
        </p>
      )}
    </section>
  );
}
