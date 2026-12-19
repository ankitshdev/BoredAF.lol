"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import type { ReactNode } from "react";
import { LegalLinks } from "@/components/legal-links";
import { LEGAL } from "@/lib/legal";

export interface LegalSection {
  title: string;
  items: readonly string[];
}

const ACCENTS = ["bg-butter", "bg-mint", "bg-sky", "bg-coral", "bg-lilac"];

// Policy names mentioned in the text become links to those pages.
const INLINE_LINKS: Record<string, string> = {
  "Refund Policy": "/refunds",
  "Privacy Policy": "/privacy",
  "Terms of Service": "/terms",
};
const INLINE_RE = new RegExp(`(${Object.keys(INLINE_LINKS).join("|")})`);

function linkify(text: string, currentPath: string): ReactNode[] {
  return text.split(INLINE_RE).map((part, i) => {
    const href = INLINE_LINKS[part];
    if (!href || href === currentPath) return part;
    return (
      <Link
        key={i}
        href={href}
        className="font-semibold text-ink underline decoration-coral decoration-2 underline-offset-4"
      >
        {part}
      </Link>
    );
  });
}

/** Shared layout for the public policy pages, styled like /safety. */
export function LegalPage({
  title,
  icon,
  intro,
  sections,
  children,
}: {
  title: string;
  icon: ReactNode;
  intro?: string;
  sections: readonly LegalSection[];
  children?: ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();

  return (
    <main className="mx-auto w-full max-w-2xl flex-1 px-5 py-7">
      <button
        onClick={() => (history.length > 1 ? router.back() : router.push("/"))}
        className="flex items-center gap-1.5 rounded-xl border-2 border-ink bg-paper px-3 py-1.5 text-xs font-semibold text-ink shadow-lift transition-all hover:-translate-y-0.5 hover:bg-butter/60 active:translate-x-[2px] active:translate-y-[2px] active:shadow-none"
      >
        <ArrowLeft size={14} />
        Back
      </button>

      <h1 className="mt-6 flex items-center gap-3 font-display text-3xl font-extrabold tracking-tight text-ink">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border-2 border-ink bg-[#c8f7dd] shadow-lift">
          {icon}
        </span>
        {title}
      </h1>
      <p className="mt-2 text-xs text-ink-soft">Last updated {LEGAL.updated}</p>
      {intro && (
        <p className="mt-4 text-sm leading-relaxed text-ink-soft">
          {linkify(intro, pathname)}
        </p>
      )}

      <div className="mt-6 flex flex-col gap-4 text-sm leading-relaxed text-ink-soft">
        {children}
        {sections.map((section, i) => (
          <section
            key={section.title}
            className="rounded-2xl border-2 border-ink bg-paper p-4 shadow-lift"
          >
            <h2 className="flex items-center gap-2 font-display text-base font-extrabold tracking-tight text-ink">
              <span
                aria-hidden="true"
                className={
                  "inline-block h-2.5 w-2.5 rounded-full border border-ink " +
                  ACCENTS[i % ACCENTS.length]
                }
              />
              {section.title}
            </h2>
            <ul className="mt-2 list-disc space-y-1.5 pl-5 marker:text-coral">
              {section.items.map((item) => (
                <li key={item}>{linkify(item, pathname)}</li>
              ))}
            </ul>
          </section>
        ))}

        <section className="rounded-2xl border-2 border-ink bg-lilac/35 p-4 shadow-lift">
          <h2 className="font-display text-base font-extrabold tracking-tight text-ink">
            Contact
          </h2>
          <p className="mt-2">
            {LEGAL.brand} is operated by {LEGAL.operator}, {LEGAL.country}.
            Questions, refund requests or data requests:{" "}
            <a
              href={`mailto:${LEGAL.email}`}
              className="font-semibold text-ink underline decoration-coral decoration-2 underline-offset-4"
            >
              {LEGAL.email}
            </a>
            .
          </p>
        </section>
      </div>

      <footer className="mt-8 flex flex-col items-center gap-4">
        <Link
          href="/"
          className="text-sm font-semibold text-ink underline decoration-coral decoration-2 underline-offset-4"
        >
          Go to {LEGAL.brand}
        </Link>
        <LegalLinks />
      </footer>
    </main>
  );
}
