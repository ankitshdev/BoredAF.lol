"use client";

import { useRouter } from "next/navigation";
import { ArrowLeft, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui";
import { LegalLinks } from "@/components/legal-links";

const SECTIONS = [
  {
    title: "What we store",
    accent: "bg-butter",
    items: [
      "An anonymous session id for free chat — no email, phone or password needed.",
      "If you create an optional account: your email address (and, with Google sign-in, the email/basic profile identifier Google shares with Supabase Auth).",
      "The nickname you choose.",
      "Your approximate location — you accept providing it while using this app; nearby people only ever see an approximate spot.",
      "Messages, only for as long as described below.",
    ],
  },
  {
    title: "Location privacy",
    accent: "bg-mint",
    items: [
      "Other people never see your exact position. The map shows an approximate spot (roughly a few hundred metres of uncertainty).",
      "You accept providing location consent while using this app; stored locations stop being used 10 minutes after you leave the Nearby screen.",
      "Random chat never uses your location at all.",
      "Stored locations are deleted automatically after 24 hours, and you stop appearing on maps as soon as your session goes idle.",
    ],
  },
  {
    title: "Temporary conversations",
    accent: "bg-sky",
    items: [
      "Messages of ended conversations are deleted after 7 days.",
      "Inactive sessions expire automatically; you disappear from discovery when you close the app.",
    ],
  },
  {
    title: "Staying safe",
    accent: "bg-coral",
    items: [
      "Never share personal details (address, workplace, social media, financial information) with strangers.",
      "Use Report and Block in any chat — blocked users can never reach you again.",
      "This is an adults-only service. You confirmed you are 18+ to join; please do not pretend otherwise.",
    ],
  },
] as const;

export default function SafetyPage() {
  const router = useRouter();

  return (
    <main className="mx-auto w-full max-w-lg flex-1 px-5 py-7">
      <button
        onClick={() => router.back()}
        className="flex items-center gap-1.5 rounded-xl border-2 border-ink bg-paper px-3 py-1.5 text-xs font-semibold text-ink shadow-lift transition-all hover:-translate-y-0.5 hover:bg-butter/60 active:translate-x-[2px] active:translate-y-[2px] active:shadow-none"
      >
        <ArrowLeft size={14} />
        Back
      </button>

      <h1 className="mt-6 flex items-center gap-3 font-display text-3xl font-extrabold tracking-tight text-ink">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border-2 border-ink bg-[#c8f7dd] shadow-lift">
          <ShieldCheck size={22} />
        </span>
        Safety &amp; <span className="marker-highlight">privacy</span>
      </h1>

      <div className="mt-6 flex flex-col gap-4 text-sm leading-relaxed text-ink-soft">
        {SECTIONS.map((section) => (
          <section
            key={section.title}
            className="rounded-2xl border-2 border-ink bg-paper p-4 shadow-lift"
          >
            <h2 className="flex items-center gap-2 font-display text-base font-extrabold tracking-tight text-ink">
              <span
                aria-hidden="true"
                className={
                  "inline-block h-2.5 w-2.5 rounded-full border border-ink " +
                  section.accent
                }
              />
              {section.title}
            </h2>
            <ul className="mt-2 list-disc space-y-1.5 pl-5 marker:text-coral">
              {section.items.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </section>
        ))}

        <section className="rounded-2xl border-2 border-ink bg-lilac/35 p-4 shadow-lift">
          <h2 className="flex items-center gap-2 font-display text-base font-extrabold tracking-tight text-ink">
            <span
              aria-hidden="true"
              className="inline-block h-2.5 w-2.5 rounded-full border border-ink bg-lilac"
            />
            Rate limits
          </h2>
          <p className="mt-2">
            To protect everyone from spam, messages and chat requests are rate
            limited on the server.
          </p>
        </section>
      </div>

      <div className="mt-8">
        <Button variant="secondary" onClick={() => router.replace("/home")}>
          Back to home
        </Button>
      </div>
      <LegalLinks safety={false} className="mt-8" />
    </main>
  );
}
