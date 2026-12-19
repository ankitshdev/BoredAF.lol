import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { LEGAL } from "@/lib/legal";

const PAGES = {
  pricing: { href: "/pricing", label: "Pricing" },
  blog: { href: "/blog", label: "Blog" },
  terms: { href: "/terms", label: "Terms" },
  privacy: { href: "/privacy", label: "Privacy" },
} as const;

type Page = keyof typeof PAGES;

const linkClass =
  "text-xs font-medium text-ink-soft underline decoration-ink/20 decoration-2 underline-offset-4 transition-colors hover:text-ink hover:decoration-coral";

/**
 * Footer: Safety badge + policy links. The Refund Policy is linked from
 * inside Terms and Pricing rather than here.
 */
export function LegalLinks({
  pages = ["pricing", "blog", "terms", "privacy"],
  safety = true,
  className = "",
}: {
  pages?: readonly Page[];
  safety?: boolean;
  className?: string;
}) {
  return (
    <nav
      aria-label="Legal"
      className={"flex flex-wrap items-center justify-center gap-x-4 gap-y-2 " + className}
    >
      {safety && (
        <Link
          href="/safety"
          className="flex h-8 items-center gap-1.5 rounded-xl border-2 border-ink bg-paper px-2.5 text-xs font-semibold text-ink shadow-lift transition-all hover:-translate-y-0.5 hover:bg-butter/60 active:translate-x-[2px] active:translate-y-[2px] active:shadow-none"
        >
          <ShieldCheck size={14} />
          Safety
        </Link>
      )}
      {pages.map((page) => (
        <Link key={page} href={PAGES[page].href} className={linkClass}>
          {PAGES[page].label}
        </Link>
      ))}
      <a href={`mailto:${LEGAL.email}`} className={linkClass}>
        Contact
      </a>
    </nav>
  );
}
