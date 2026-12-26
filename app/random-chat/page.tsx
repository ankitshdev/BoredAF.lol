import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { A } from "@/components/blog-link";
import { LegalLinks } from "@/components/legal-links";
import { LEGAL } from "@/lib/legal";

export const metadata: Metadata = {
  title: "Random chat: text with strangers, no signup — BoredAF.lol",
  description:
    "Random chat on BoredAF.lol pairs you with a stranger anywhere for a free, one-to-one text chat. No signup, no location, adults 18+. How it works and what to expect.",
  alternates: { canonical: "/random-chat" },
  openGraph: {
    title: "Random chat: text with strangers, no signup",
    description:
      "Free one-to-one random text chat with strangers. No signup, no location, adults 18+.",
    siteName: "BoredAF.lol",
    // A child openGraph replaces the inherited file-based image, so name it again.
    images: { url: "/opengraph-image.png", width: 1200, height: 630 },
  },
};

const PROSE =
  "mt-6 text-[15px] leading-relaxed text-ink-soft " +
  "[&_h2]:mt-9 [&_h2]:font-display [&_h2]:text-xl [&_h2]:font-extrabold [&_h2]:tracking-tight [&_h2]:text-ink " +
  "[&_h3]:mt-5 [&_h3]:font-display [&_h3]:text-base [&_h3]:font-extrabold [&_h3]:text-ink " +
  "[&_p]:mt-3 [&_strong]:text-ink " +
  "[&_ul]:mt-3 [&_ul]:list-disc [&_ol]:mt-3 [&_ol]:list-decimal [&_ul]:space-y-1.5 [&_ol]:space-y-1.5 " +
  "[&_ul]:pl-5 [&_ol]:pl-5 [&_li]:marker:text-coral";

function StartButton() {
  return (
    <Link
      href="/"
      data-ml-goal="random_chat_cta"
      className="mt-4 inline-flex items-center gap-1.5 rounded-xl border-2 border-ink bg-coral px-4 py-2 text-sm font-bold text-white shadow-lift transition-all hover:-translate-y-0.5"
    >
      Start a random chat
      <ArrowRight size={16} />
    </Link>
  );
}

export default function RandomChatPage() {
  return (
    <main className="mx-auto w-full max-w-2xl flex-1 px-5 py-7">
      <article>
        <h1 className="font-display text-3xl font-extrabold tracking-tight text-ink sm:text-4xl">
          Random chat with strangers, <span className="marker-highlight">text only</span>
        </h1>
        <p className="mt-4 text-base leading-relaxed text-ink">
          Random Chat on BoredAF.lol pairs you with one stranger, anywhere in the
          world, for a one-to-one text chat. It&rsquo;s free, needs no signup or
          download, never asks for your location, and is for adults 18+ only.
        </p>
        <StartButton />

        <div className={PROSE}>
          <h2>How random chat works</h2>
          <ol>
            <li>
              Tap the big orange start button on the{" "}
              <A href="/">home page</A>. You get a random nickname, and tapping
              confirms you&rsquo;re 18 or over.
            </li>
            <li>
              Pick <strong>Random Chat</strong>. You&rsquo;re matched with someone
              who is online and looking. If nobody is free within a minute, the
              search keeps going, and you can check who&rsquo;s nearby or invite a
              friend while you wait.
            </li>
            <li>
              Say hi. If you&rsquo;re stuck for an opener, the icebreaker button
              suggests a question, and quick stickers are one tap away.
            </li>
            <li>
              Leave whenever you like. A chat also closes on its own after 60
              seconds without a new message, so nobody is left waiting.
            </li>
          </ol>
          <p>
            People you chatted with in the last hour are matched with you after
            everyone else, so you meet someone new first. When only two of you
            are online, you reconnect straight away.
          </p>

          <h2>Why it&rsquo;s text only</h2>
          <p>
            Video roulette puts your face and your room on a stranger&rsquo;s
            screen, where it can be recorded. With text, you decide every word you
            share, and nothing about how you look or where you are goes with it. Our
            guide to{" "}
            <A href="/blog/omegle-alternatives">Omegle alternatives</A> compares
            what other random chat sites do.
          </p>

          <h2>Safety in every random chat</h2>
          <ul>
            <li>Report and block are in every chat. A blocked person can never reach you again.</li>
            <li>Links, @handles and phone numbers are hidden in messages, which makes &ldquo;add me on WhatsApp&rdquo; harder.</li>
            <li>Messages from ended chats are deleted after 7 days.</li>
            <li>Random Chat never uses your location.</li>
          </ul>
          <p>
            The details are on our <A href="/safety">safety page</A> and in the{" "}
            <A href="/privacy">privacy policy</A>.
          </p>

          <h2>Random chat or People Nearby?</h2>
          <p>
            Random Chat matches you with anyone, anywhere, without your location.
            People Nearby shows who&rsquo;s online around you on a map, at an
            approximate spot a few hundred metres off, and lets you send a Say Hi
            request. Read{" "}
            <A href="/blog/chat-with-people-nearby-privately">
              how nearby chat keeps your exact location private
            </A>{" "}
            before you turn it on.
          </p>

          <h2>Questions about random chat</h2>
          <h3>Is random chat free?</h3>
          <p>
            Yes, and unlimited. An optional{" "}
            <A href="/pricing">Weekly Pass</A> ({LEGAL.passPrice}, one-time, 7
            days, no auto-renewal) gives you priority when several people are
            waiting, and lets you skip a chat right away instead of after 10
            seconds.
          </p>
          <h3>Do I need an account?</h3>
          <p>
            No. You chat with an anonymous session and a random nickname. An
            account is optional.
          </p>
          <h3>Can I choose who I&rsquo;m matched with?</h3>
          <p>
            No. Matching is random. If you&rsquo;d rather talk to someone close
            by, use People Nearby instead.
          </p>
          <h3>Is it OK for under-18s?</h3>
          <p>No. BoredAF.lol is for adults 18 and over only.</p>
        </div>
      </article>

      <section className="mt-10 rounded-2xl border-2 border-ink bg-[#c8f7dd] p-5 shadow-pop">
        <p className="font-display text-lg font-extrabold tracking-tight text-ink">
          Someone&rsquo;s bored right now too.
        </p>
        <p className="mt-1 text-sm text-ink">
          Free random text chat. No signup, no download, no location.
        </p>
        <StartButton />
      </section>

      <footer className="mt-8 flex justify-center">
        <LegalLinks />
      </footer>
    </main>
  );
}
