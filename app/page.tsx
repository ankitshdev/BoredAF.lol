"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  ArrowRight,
  Lock,
  ShieldCheck,
  Sparkles,
  Zap,
} from "lucide-react";
import type { CSSProperties } from "react";
import { useAppState } from "@/components/providers";
import { AuthDialog } from "@/components/auth-dialog";
import { LegalLinks } from "@/components/legal-links";
import { Button, ErrorState, Wordmark } from "@/components/ui";

const FEATURES = [
  { icon: Sparkles, label: "No signup for free chat" },
  { icon: Zap, label: "Free to use" },
  { icon: Lock, label: "Private temp chats" },
  { icon: ShieldCheck, label: "Adults 18+ only" },
] as const;

export default function LandingPage() {
  const { status, errorMessage, retry, isAnonymous, accountEmail } =
    useAppState();
  const router = useRouter();
  const [accountOpen, setAccountOpen] = useState(false);

  // The button shows before the session is ready; an early tap waits for it.
  const [wantsGo, setWantsGo] = useState(false);
  const go = () => setWantsGo(true);
  useEffect(() => {
    if (!wantsGo) return;
    if (status === "ready") router.push("/home");
    else if (status === "needs-setup") router.push("/setup");
  }, [wantsGo, status, router]);

  return (
    <main className="relative flex flex-1 flex-col overflow-hidden">
      {/* Soft color blobs in the background */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-20 -top-24 h-72 w-72 rounded-full bg-butter/60 blur-2xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -left-24 top-1/3 h-64 w-64 rounded-full bg-lilac/50 blur-2xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-24 right-1/4 h-56 w-56 rounded-full bg-[#b8f2d0]/70 blur-2xl"
      />

      {/* Phones/tablets: one column. Desktop: copy + CTA left, illustration right. */}
      <div className="relative mx-auto flex w-full max-w-lg flex-1 flex-col justify-center px-6 py-10 short:py-6 lg:grid lg:py-6 lg:max-w-5xl lg:grid-cols-2 lg:content-center lg:gap-x-16 lg:px-10">
        <header className="lg:col-start-1">
          <Wordmark />
        </header>

        <h1 className="mt-7 text-balance font-display text-[clamp(2.2rem,11vw,2.6rem)] font-extrabold leading-[1.04] tracking-tight text-ink short:mt-5 sm:text-5xl lg:col-start-1 lg:text-[clamp(2.75rem,7.5vh,3.75rem)]">
          Bored?
          <br />
          Someone <span className="marker-highlight">nearby</span> is too.
        </h1>
        <p className="mt-4 max-w-md text-base leading-relaxed text-ink-soft short:mt-3 lg:col-start-1 lg:text-lg">
          Meet strangers nearby or chat with someone random. No signup to chat.
          No downloads. Just conversations.
        </p>

        {/* Playful little radar illustration */}
        <div
          aria-hidden="true"
          className="relative mt-7 h-56 shrink-0 overflow-hidden rounded-3xl border-2 border-ink bg-paper shadow-pop short:mt-5 short:h-40 lg:short:h-[min(26rem,58vh)] lg:col-start-2 lg:row-span-5 lg:row-start-1 lg:mt-0 lg:h-[min(26rem,58vh)] lg:self-center"
        >
          <div className="absolute -left-12 -top-12 h-40 w-40 rounded-full bg-lilac/50 lg:h-56 lg:w-56" />
          <div className="absolute -bottom-16 -right-10 h-48 w-48 rounded-full bg-butter/60 lg:h-64 lg:w-64" />
          <div className="absolute left-1/2 top-1/2 h-48 w-48 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-dashed border-ink/15 short:h-36 short:w-36 lg:h-80 lg:w-80 lg:short:h-64 lg:short:w-64" />
          <div className="absolute left-1/2 top-1/2 h-28 w-28 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-dashed border-ink/15 short:h-20 short:w-20 lg:h-48 lg:w-48 lg:short:h-40 lg:short:w-40" />

          {/* Your marker */}
          <div className="absolute left-1/2 top-1/2 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-1.5">
            <span className="rounded-lg border-2 border-ink bg-sky px-2 py-0.5 text-[11px] font-bold shadow-lift">
              You
            </span>
            <span className="relative flex h-5 w-5 items-center justify-center">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-blue-400 opacity-50 motion-reduce:hidden" />
              <span className="relative h-4 w-4 rounded-full border-2 border-ink bg-blue-500" />
            </span>
          </div>

          {/* Floating pins */}
          <span
            className="animate-float absolute left-[18%] top-[16%] h-4 w-4 rounded-full border-2 border-ink bg-mint shadow-lift"
            style={{ "--float-rotate": "0deg" } as CSSProperties}
          />
          <span
            className="animate-float-slow absolute right-[16%] top-[48%] h-4 w-4 rounded-full border-2 border-ink bg-mint shadow-lift"
            style={{ "--float-rotate": "0deg" } as CSSProperties}
          />
          <span
            className="animate-float absolute bottom-[14%] left-[36%] h-4 w-4 rounded-full border-2 border-ink bg-mint shadow-lift [animation-delay:0.8s]"
            style={{ "--float-rotate": "0deg" } as CSSProperties}
          />

          {/* Speech bubbles */}
          <div
            className="animate-float absolute left-[8%] top-[26%]"
            style={{ "--float-rotate": "-5deg" } as CSSProperties}
          >
            <div className="rounded-2xl rounded-bl-sm border-2 border-ink bg-butter px-3 py-1.5 font-display text-sm font-bold shadow-lift">
              hey 👋
            </div>
          </div>
          <div
            className="animate-float-slow absolute bottom-[14%] right-[7%]"
            style={{ "--float-rotate": "4deg" } as CSSProperties}
          >
            <div className="rounded-2xl rounded-br-sm border-2 border-ink bg-paper px-3 py-1.5 font-display text-sm font-bold shadow-lift">
              hi there!
            </div>
          </div>
        </div>

        <div className="mt-7 short:mt-5 lg:col-start-1">
          {status === "error" ? (
            <ErrorState
              title="Can't start right now"
              message={errorMessage ?? "Unknown error."}
              action={
                <Button variant="secondary" onClick={retry}>
                  Try again
                </Button>
              }
            />
          ) : (
            <Button
              className="group h-16 w-full text-lg! font-extrabold! shadow-pop short:h-14"
              onClick={go}
            >
              <Sparkles size={20} />
              Find someone
              <ArrowRight
                size={20}
                className="transition-transform group-hover:translate-x-1"
              />
            </Button>
          )}
        </div>

        <ul className="mt-4 flex flex-wrap gap-1.5 text-xs short:mt-3 lg:col-start-1">
          {FEATURES.map(({ icon: Icon, label }) => (
            <li
              key={label}
              className="flex items-center gap-1.5 whitespace-nowrap rounded-full border border-ink/15 bg-paper/70 px-2.5 py-1 font-medium text-ink-soft"
            >
              <Icon size={13} className="shrink-0 text-coral-dark" />
              {label}
            </li>
          ))}
        </ul>
      </div>

      <footer className="relative flex flex-col items-center gap-3 px-6 pb-6 lg:flex-row lg:justify-center lg:gap-5 lg:pb-5">
        <button
          type="button"
          onClick={() => setAccountOpen(true)}
          className="text-sm font-medium text-ink-soft underline decoration-ink/20 decoration-2 underline-offset-4 transition-colors hover:text-ink hover:decoration-coral"
        >
          {isAnonymous ? "Sign in" : accountEmail ?? "Account"}
        </button>
        <LegalLinks />
      </footer>

      {accountOpen && (
        <AuthDialog
          open
          initialMode="signin"
          onClose={() => setAccountOpen(false)}
        />
      )}
    </main>
  );
}
