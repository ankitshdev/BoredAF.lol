import Link from "next/link";
import type { ReactNode } from "react";

const cls =
  "font-semibold text-ink underline decoration-coral decoration-2 underline-offset-4";

/** Link inside blog prose: internal paths use next/link, others open in a new tab. */
export function A({ href, children }: { href: string; children: ReactNode }) {
  if (href.startsWith("/")) {
    return (
      <Link href={href} className={cls}>
        {children}
      </Link>
    );
  }
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={cls}>
      {children}
    </a>
  );
}
