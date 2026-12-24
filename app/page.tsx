"use client";

import Link from "next/link";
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
import { LEGAL } from "@/lib/legal";
import { randomNickname } from "@/lib/nickname";
import { friendlyError } from "@/lib/errors";
import type { Gender } from "@/lib/types";

// The landing button rotates through these every few seconds.
const CTA_LABELS = [
  "Talk to a stranger, mom's not here",
  "Summon a human",
  "Cure my boredom",
  "I'm bored AF, let's go",
] as const;

const GENDERS = [
  { value: "girl", label: "Girl" },
  { value: "boy", label: "Boy" },
  { value: "none", label: "Prefer not to say" },
] as const;

const FEATURES = [
  { icon: Sparkles, label: "No signup for free chat" },
  { icon: Zap, label: "Free to use" },
  { icon: Lock, label: "Private temp chats" },
  { icon: ShieldCheck, label: "Adults 18+ only" },
] as const;

const STEPS = [
  {
    title: "Get a nickname",
    body: "Open the site, confirm you're 18+ and you get a random nickname. No email, no app to install.",
    accent: "bg-butter",
  },
  {
    title: "Find someone",
    body: (
      <>
        See who&apos;s around you on the map and say hi, or tap{" "}
        <Link href="/random-chat" className="font-semibold text-ink underline decoration-coral decoration-2 underline-offset-4">
          Random Chat
        </Link>{" "}
        to get matched with a stranger anywhere.
      </>
    ),
    accent: "bg-[#bff3d4]",
  },
  {
    title: "Just talk",
    body: "Anonymous text chat. Skip whenever you like; chats close on their own when they go quiet.",
    accent: "bg-lilac",
  },
] as const;

const FAQ = [
  {
    q: "Is BoredAF.lol free?",
    a: `Yes. Chatting is free. An optional Weekly Pass (${LEGAL.passPrice}, one-time, 7 days, no auto-renewal) adds 100 km reach, Region hop and longer chats.`,
  },
  {
    q: "Do I need to sign up?",
    a: "No. You chat with an anonymous session and a random nickname. An account is optional, for example to keep a Weekly Pass across devices.",
  },
  {
    q: "Can people see my exact location?",
    a: "No. Nearby people only see an approximate spot, a few hundred metres off, and Random Chat never asks for your location.",
  },
  {
    q: "How long are messages kept?",
    a: "Messages from ended chats are deleted after 7 days.",
  },
  {
    q: "Is it safe?",
    a: "It's for adults 18+ only. Links, @handles and phone numbers are hidden in chat, and you can report or block anyone in one tap.",
  },
] as const;

export default function LandingPage() {
  const {
    status,
    errorMessage,
    retry,
    isAnonymous,
    accountEmail,
    completeSetup,
    gender: savedGender,
    updateGender,
  } = useAppState();
  const router = useRouter();
  const [accountOpen, setAccountOpen] = useState(false);
  // null = not touched on this visit, so a returning visitor's saved
  // choice is shown and left alone.
  const [choice, setChoice] = useState<Gender | "none" | null>(null);
  // A saved null means "not disclosed", so it shows as Prefer not to say.
  const selected =
    choice ?? (status === "ready" ? (savedGender ?? "none") : null);
  const [setupError, setSetupError] = useState<string | null>(null);

  // The button shows before the session is ready; an early tap waits for it.
  // Tapping is the 18+ confirmation (stated right under the button), so a
  // new visitor gets a random nickname and lands on /home in one step.
  const [wantsGo, setWantsGo] = useState(false);
  const [labelIndex, setLabelIndex] = useState(0);
  useEffect(() => {
    if (wantsGo) return;
    const handle = window.setInterval(
      () => setLabelIndex((i) => (i + 1) % CTA_LABELS.length),
      3000
    );
    return () => window.clearInterval(handle);
  }, [wantsGo]);
  const go = () => {
    setSetupError(null);
    setWantsGo(true);
  };
  useEffect(() => {
    if (!wantsGo) return;
    const picked = choice === "none" ? null : choice;
    let cancelled = false;
    if (status === "ready") {
      if (choice === null || picked === savedGender) {
        router.push("/home");
        return;
      }
      // Gender is optional: a failed save must not block chatting.
      updateGender(picked)
        .catch(() => {})
        .finally(() => {
          if (!cancelled) router.push("/home");
        });
      return () => {
        cancelled = true;
      };
    }
    if (status !== "needs-setup") return;
    completeSetup(randomNickname(), undefined, picked)
      .then(() => {
        if (!cancelled) router.push("/home");
      })
      .catch((error) => {
        if (cancelled) return;
        setSetupError(friendlyError(error));
        setWantsGo(false);
      });
    return () => {
      cancelled = true;
    };
    // choice is read once at tap time; changing it mid-request must not re-run setup.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantsGo, status, router, completeSetup]);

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
      <div className="relative mx-auto flex min-h-svh w-full max-w-lg flex-1 flex-col justify-center px-6 py-10 short:py-6 lg:grid lg:py-6 lg:max-w-5xl lg:grid-cols-2 lg:content-center lg:gap-x-16 lg:px-10">
        <header className="lg:col-start-1">
          <Wordmark />
        </header>

        <h1 className="mt-7 text-balance font-display text-[clamp(2.2rem,11vw,2.6rem)] font-extrabold leading-[1.04] tracking-tight text-ink short:mt-5 sm:text-5xl lg:col-start-1 lg:text-[clamp(2.75rem,7.5vh,3.75rem)]">
          Bored?
          <span className="mt-1 block text-[0.7em]">
            Someone <span className="marker-highlight">nearby</span> is too.
          </span>
        </h1>
        <p className="mt-4 max-w-md text-base leading-relaxed text-ink-soft short:mt-3 lg:col-start-1 lg:text-lg">
          Text chat with strangers nearby or someone random. No signup to chat.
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
            <>
              <fieldset className="mb-3">
                <legend className="mb-1.5 text-sm font-bold text-ink">
                  I&apos;m a
                </legend>
                <div className="flex flex-wrap gap-2">
                  {GENDERS.map(({ value, label }) => (
                    <label
                      key={value}
                      className="cursor-pointer rounded-xl border-2 border-ink bg-paper px-3.5 py-2 text-sm font-bold text-ink shadow-lift transition-colors has-checked:bg-butter has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-coral"
                    >
                      <input
                        type="radio"
                        name="gender"
                        value={value}
                        checked={selected === value}
                        onChange={() => setChoice(value)}
                        className="sr-only"
                      />
                      {label}
                    </label>
                  ))}
                </div>
              </fieldset>
              <Button
                className="group h-16 w-full text-lg! font-extrabold! shadow-pop short:h-14"
                onClick={go}
                loading={wantsGo}
                data-ml-goal="get_started"
              >
                <Sparkles size={20} className="shrink-0" />
                {/* Long labels wrap to two even lines on small phones. */}
                <span
                  key={labelIndex}
                  className="animate-sheet-up text-balance leading-tight"
                >
                  {CTA_LABELS[labelIndex]}
                </span>
                <ArrowRight
                  size={20}
                  className="shrink-0 transition-transform group-hover:translate-x-1"
                />
              </Button>
              <p className="mt-2 text-center text-xs text-ink-soft">
                By tapping, you confirm you&apos;re 18+ and accept the{" "}
                <Link
                  href="/privacy"
                  className="font-bold underline decoration-2 underline-offset-2 hover:text-coral"
                >
                  privacy policy
                </Link>
                .
              </p>
              {setupError && (
                <p
                  role="alert"
                  className="mt-2 rounded-xl border-2 border-red-500 bg-red-50 px-3 py-2.5 text-sm font-medium text-red-700"
                >
                  {setupError}
                </p>
              )}
            </>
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

      {/* How it works + FAQ: below the fold, readable by search engines. */}
      <section className="relative mx-auto w-full max-w-lg px-6 pb-10 lg:max-w-5xl lg:px-10">
        <h2 className="font-display text-2xl font-extrabold tracking-tight text-ink">
          How it works
        </h2>
        <ol className="mt-4 grid gap-3 lg:grid-cols-3">
          {STEPS.map((step, i) => (
            <li
              key={step.title}
              className="rounded-3xl border-2 border-ink bg-paper p-5 shadow-sticker"
            >
              <span
                className={
                  "flex h-9 w-9 items-center justify-center rounded-xl border-2 border-ink font-display text-base font-extrabold text-ink " +
                  step.accent
                }
              >
                {i + 1}
              </span>
              <h3 className="mt-3 font-display text-lg font-extrabold text-ink">
                {step.title}
              </h3>
              <p className="mt-1 text-sm leading-relaxed text-ink-soft">{step.body}</p>
            </li>
          ))}
        </ol>

        <h2 className="mt-10 font-display text-2xl font-extrabold tracking-tight text-ink">
          Questions
        </h2>
        <div className="mt-4 grid gap-2.5 lg:grid-cols-2 lg:items-start">
          {FAQ.map(({ q, a }) => (
            <details
              key={q}
              className="group rounded-2xl border-2 border-ink/15 bg-paper/80 px-4 py-3 open:border-ink"
            >
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 font-display text-base font-bold text-ink [&::-webkit-details-marker]:hidden">
                <h3>{q}</h3>
                <ArrowRight
                  size={16}
                  className="shrink-0 transition-transform group-open:rotate-90"
                />
              </summary>
              <p className="mt-2 text-sm leading-relaxed text-ink-soft">{a}</p>
            </details>
          ))}
        </div>
      </section>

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
