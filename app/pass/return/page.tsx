"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Check, Clock3, Crown, X } from "lucide-react";
import { useAppState } from "@/components/providers";
import { Button, Spinner, Wordmark } from "@/components/ui";

const POLL_MS = 1500;
const MAX_ATTEMPTS = 16; // ~24 seconds after the return redirect

type Outcome = "pending" | "cancelled" | "failed" | "active" | "timeout";

function PassReturnContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { pass, refreshPass, status } = useAppState();
  const [gaveUp, setGaveUp] = useState(false);
  const [retryKey, setRetryKey] = useState(0);

  const cancelled =
    searchParams.has("cancelled") || searchParams.get("status") === "cancelled";
  const failed = searchParams.get("status") === "failed";
  const active = pass?.active === true;

  // Poll for fulfillment after returning from checkout.
  useEffect(() => {
    if (status !== "ready") return;
    if (active || cancelled || failed || gaveUp) return;

    let attempts = 0;
    void refreshPass();
    const timer = window.setInterval(() => {
      attempts += 1;
      if (attempts > MAX_ATTEMPTS) {
        window.clearInterval(timer);
        setGaveUp(true);
        return;
      }
      void refreshPass();
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [status, active, cancelled, failed, gaveUp, refreshPass, retryKey]);

  // Once active, take the user back into the app.
  useEffect(() => {
    if (!active) return;
    const timer = window.setTimeout(() => router.replace("/home"), 2200);
    return () => window.clearTimeout(timer);
  }, [active, router]);

  const retry = () => {
    setGaveUp(false);
    setRetryKey((key) => key + 1);
    void refreshPass();
  };

  let outcome: Outcome = "pending";
  if (cancelled) outcome = "cancelled";
  else if (failed) outcome = "failed";
  else if (active) outcome = "active";
  else if (gaveUp || status === "error" || status === "needs-setup") {
    outcome = "timeout";
  }

  const expiresLabel =
    active && pass?.expires_at
      ? new Date(pass.expires_at).toLocaleString(undefined, {
          month: "short",
          day: "numeric",
          hour: "numeric",
          minute: "2-digit",
        })
      : null;

  return (
    <main className="relative mx-auto flex w-full max-w-md flex-1 flex-col justify-center overflow-hidden px-6 py-12">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-16 -top-16 h-52 w-52 rounded-full bg-butter/60 blur-2xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -left-20 bottom-10 h-52 w-52 rounded-full bg-lilac/50 blur-2xl"
      />
      <div className="relative">
        <Wordmark />

        {outcome === "active" ? (
          <section
            aria-live="polite"
            className="mt-6 rounded-2xl border-2 border-ink bg-paper p-5 shadow-sticker"
          >
            <span className="flex h-11 w-11 items-center justify-center rounded-xl border-2 border-ink bg-mint text-ink shadow-lift">
              <Check size={20} strokeWidth={3} aria-hidden="true" />
            </span>
            <h1 className="mt-3 font-display text-2xl font-extrabold tracking-tight text-ink">
              Weekly Pass is active
            </h1>
            <p className="mt-1.5 text-sm leading-relaxed text-ink-soft">
              Your 7-day pass is live{expiresLabel ? ` until ${expiresLabel}` : ""}.
              Enjoy 100 km reach, Region hop, double Say Hi limits, instant skip
              and cosmetics.
            </p>
            <Link href="/home" className="mt-4 block">
              <Button className="w-full">
                <Crown size={15} aria-hidden="true" />
                Back to BoredAF
              </Button>
            </Link>
            <p className="mt-2 text-center text-[11px] font-semibold text-ink-soft/80">
              Taking you back automatically…
            </p>
          </section>
        ) : outcome === "cancelled" ? (
          <section className="mt-6 rounded-2xl border-2 border-ink bg-paper p-5 shadow-sticker">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl border-2 border-ink bg-cream text-ink shadow-lift">
              <X size={20} strokeWidth={3} aria-hidden="true" />
            </span>
            <h1 className="mt-3 font-display text-2xl font-extrabold tracking-tight text-ink">
              Checkout cancelled
            </h1>
            <p className="mt-1.5 text-sm leading-relaxed text-ink-soft">
              No charge was made. Free chat stays free, and you can grab a
              Weekly Pass whenever you like from your account.
            </p>
            <Link href="/home" className="mt-4 block">
              <Button className="w-full">Back to BoredAF</Button>
            </Link>
          </section>
        ) : outcome === "failed" ? (
          <section className="mt-6 rounded-2xl border-2 border-ink bg-paper p-5 shadow-sticker">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl border-2 border-ink bg-coral text-cream shadow-lift">
              <X size={20} strokeWidth={3} aria-hidden="true" />
            </span>
            <h1 className="mt-3 font-display text-2xl font-extrabold tracking-tight text-ink">
              Payment didn&apos;t go through
            </h1>
            <p className="mt-1.5 text-sm leading-relaxed text-ink-soft">
              You weren&apos;t charged for a pass. You can try again from your
              account whenever you&apos;re ready.
            </p>
            <Link href="/home" className="mt-4 block">
              <Button className="w-full">Back to BoredAF</Button>
            </Link>
          </section>
        ) : outcome === "timeout" ? (
          <section className="mt-6 rounded-2xl border-2 border-ink bg-paper p-5 shadow-sticker">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl border-2 border-ink bg-butter text-ink shadow-lift">
              <Clock3 size={20} strokeWidth={3} aria-hidden="true" />
            </span>
            <h1 className="mt-3 font-display text-2xl font-extrabold tracking-tight text-ink">
              Still confirming your payment
            </h1>
            <p className="mt-1.5 text-sm leading-relaxed text-ink-soft">
              If you completed checkout, your Weekly Pass will activate as soon
              as Dodo Payments confirms it — usually within seconds. Check your
              account again in a moment.
            </p>
            <div className="mt-4 flex flex-col gap-2">
              <Button className="w-full" onClick={retry}>
                Check again
              </Button>
              <Link href="/home" className="block">
                <Button variant="secondary" className="w-full">
                  Back to BoredAF
                </Button>
              </Link>
            </div>
          </section>
        ) : (
          <section
            aria-live="polite"
            className="mt-6 rounded-2xl border-2 border-ink bg-paper p-5 shadow-sticker"
          >
            <span className="flex h-11 w-11 items-center justify-center rounded-xl border-2 border-ink bg-butter text-ink shadow-lift">
              <Crown size={20} aria-hidden="true" />
            </span>
            <h1 className="mt-3 font-display text-2xl font-extrabold tracking-tight text-ink">
              Confirming your payment
            </h1>
            <Spinner label="Hang tight — this usually takes a few seconds…" />
          </section>
        )}
      </div>
    </main>
  );
}

export default function PassReturnPage() {
  return (
    <Suspense
      fallback={
        <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-6 py-12">
          <Wordmark />
          <Spinner label="Checking your payment…" />
        </main>
      }
    >
      <PassReturnContent />
    </Suspense>
  );
}
