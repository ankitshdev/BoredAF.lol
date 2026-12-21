import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { LegalLinks } from "@/components/legal-links";
import { POSTS, formatDate } from "@/lib/blog";

export const metadata: Metadata = {
  title: "Blog — BoredAF.lol",
  description:
    "Ideas for when you're bored, plus guides to talking to strangers online safely: choosing a random chat site, keeping your location private, and avoiding common scams.",
  alternates: { canonical: "/blog" },
};

export default function BlogIndexPage() {
  return (
    <main className="mx-auto w-full max-w-2xl flex-1 px-5 py-7">
      <Link
        href="/"
        className="inline-flex items-center gap-1.5 rounded-xl border-2 border-ink bg-paper px-3 py-1.5 text-xs font-semibold text-ink shadow-lift transition-all hover:-translate-y-0.5 hover:bg-butter/60"
      >
        <ArrowLeft size={14} />
        Home
      </Link>
      <h1 className="mt-6 font-display text-3xl font-extrabold tracking-tight text-ink">
        Blog
      </h1>
      <p className="mt-2 text-sm text-ink-soft">
        Ideas for when you&rsquo;re bored, and guides to talking to strangers
        online, safely.
      </p>

      <ul className="mt-6 flex flex-col gap-4">
        {POSTS.map((post) => (
          <li key={post.slug}>
            <Link
              href={`/blog/${post.slug}`}
              className="block rounded-2xl border-2 border-ink bg-paper p-4 shadow-lift transition-all hover:-translate-y-0.5 hover:bg-butter/30"
            >
              <h2 className="font-display text-lg font-extrabold tracking-tight text-ink">
                {post.title}
              </h2>
              <p className="mt-1 text-sm leading-relaxed text-ink-soft">
                {post.description}
              </p>
              <p className="mt-2 text-xs text-ink-soft">
                <time dateTime={post.date}>{formatDate(post.date)}</time>
              </p>
            </Link>
          </li>
        ))}
      </ul>

      <footer className="mt-8 flex justify-center">
        <LegalLinks />
      </footer>
    </main>
  );
}
