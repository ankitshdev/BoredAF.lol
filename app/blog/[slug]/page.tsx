import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { LegalLinks } from "@/components/legal-links";
import { AUTHOR, POSTS, formatDate, getPost } from "@/lib/blog";

export const dynamicParams = false;

export function generateStaticParams() {
  return POSTS.map((p) => ({ slug: p.slug }));
}

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const post = getPost((await params).slug);
  if (!post) return {};
  return {
    title: `${post.title} — BoredAF.lol`,
    description: post.description,
    alternates: { canonical: `/blog/${post.slug}` },
    openGraph: {
      type: "article",
      title: post.title,
      description: post.description,
      publishedTime: post.date,
      modifiedTime: post.updated,
      siteName: "BoredAF.lol",
      // Child openGraph replaces the inherited file-based image, so name it again.
      images: { url: "/opengraph-image.png", width: 1200, height: 630, alt: "BoredAF.lol: bored? Someone nearby is too. Chat with strangers near you or at random." },
    },
  };
}

const PROSE =
  "mt-6 text-[15px] leading-relaxed text-ink-soft " +
  "[&_h2]:mt-9 [&_h2]:font-display [&_h2]:text-xl [&_h2]:font-extrabold [&_h2]:tracking-tight [&_h2]:text-ink " +
  "[&_h3]:mt-6 [&_h3]:font-display [&_h3]:text-base [&_h3]:font-extrabold [&_h3]:text-ink " +
  "[&_p]:mt-3 [&_strong]:text-ink " +
  "[&_ul]:mt-3 [&_ul]:list-disc [&_ol]:mt-3 [&_ol]:list-decimal [&_ul]:space-y-1.5 [&_ol]:space-y-1.5 " +
  "[&_ul]:pl-5 [&_ol]:pl-5 [&_li]:marker:text-coral";

export default async function BlogPostPage({ params }: Props) {
  const post = getPost((await params).slug);
  if (!post) notFound();

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: post.title,
    description: post.description,
    datePublished: post.date,
    dateModified: post.updated ?? post.date,
    mainEntityOfPage: `https://boredaf.lol/blog/${post.slug}`,
    image: "https://boredaf.lol/opengraph-image.png",
    author: { "@type": "Person", name: AUTHOR.name, description: AUTHOR.bio },
    publisher: { "@type": "Organization", name: "BoredAF.lol", url: "https://boredaf.lol" },
  };

  return (
    <main className="mx-auto w-full max-w-2xl flex-1 px-5 py-7">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c"),
        }}
      />
      <Link
        href="/blog"
        className="inline-flex items-center gap-1.5 rounded-xl border-2 border-ink bg-paper px-3 py-1.5 text-xs font-semibold text-ink shadow-lift transition-all hover:-translate-y-0.5 hover:bg-butter/60"
      >
        <ArrowLeft size={14} />
        Blog
      </Link>

      <article>
        <h1 className="mt-6 font-display text-3xl font-extrabold tracking-tight text-ink sm:text-4xl">
          {post.title}
        </h1>
        <p className="mt-2 text-xs text-ink-soft">
          By {AUTHOR.name} · <time dateTime={post.date}>{formatDate(post.date)}</time>
          {post.updated && (
            <>
              {" "}· Updated <time dateTime={post.updated}>{formatDate(post.updated)}</time>
            </>
          )}
        </p>

        <section className="mt-6 rounded-2xl border-2 border-ink bg-butter/40 p-4 shadow-lift">
          <h2 className="font-display text-base font-extrabold tracking-tight text-ink">
            Key takeaways
          </h2>
          <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-ink marker:text-coral">
            {post.takeaways.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </section>

        <div className={PROSE}>{post.body()}</div>

        <p className="mt-8 border-t-2 border-ink/10 pt-4 text-sm text-ink-soft">
          <strong className="text-ink">About the author.</strong> {AUTHOR.bio}
        </p>
      </article>

      <section className="mt-10 rounded-2xl border-2 border-ink bg-[#c8f7dd] p-5 shadow-pop">
        <p className="font-display text-lg font-extrabold tracking-tight text-ink">
          Bored right now?
        </p>
        <p className="mt-1 text-sm text-ink">
          Anonymous text chat with people nearby or anywhere. Free, no signup.
        </p>
        <Link
          href="/"
          data-ml-goal="blog_cta"
          className="mt-3 inline-flex items-center gap-1.5 rounded-xl border-2 border-ink bg-coral px-4 py-2 text-sm font-bold text-white shadow-lift transition-all hover:-translate-y-0.5"
        >
          Start chatting
          <ArrowRight size={16} />
        </Link>
      </section>

      <footer className="mt-8 flex justify-center">
        <LegalLinks />
      </footer>
    </main>
  );
}
