import type { Metadata } from "next";
import { Crown } from "lucide-react";
import { LegalPage } from "@/components/legal-page";
import { LEGAL } from "@/lib/legal";

export const metadata: Metadata = {
  title: "Pricing — BoredAF.lol",
  description: `Free to chat. Optional Weekly Pass for ${LEGAL.passPrice}, one-time, 7 days, no auto-renewal.`,
  alternates: { canonical: "/pricing" },
};

const SECTIONS = [
  {
    title: "Free — always",
    items: [
      "Chat with a random nickname, no signup needed.",
      "People Nearby map with 3 / 10 / 20 / 50 km range.",
      "Unlimited Random Chat.",
      "Say Hi: 5 requests per 2 minutes, up to 3 waiting at once.",
      "Report, block, end chat and location privacy are never paid features.",
    ],
  },
  {
    title: "Weekly Pass perks",
    items: [
      "Pass badge and a subtle highlight on your map pin and in chats.",
      "Wider reach: 100 km nearby range, plus Region hop to browse anywhere in the world without sharing GPS.",
      "Double Say Hi: 10 requests per 2 minutes, 6 waiting, and requests last 5 minutes instead of 1.",
      "Longer chats: 3 minutes before an idle conversation closes, instead of 60 seconds.",
      "Pick your own nickname. It switches back to a random one when the pass ends.",
      "Priority in Random Chat: when several people are waiting, pass holders are matched first.",
      "Keep chatting: agree with the other person to keep a chat open without the reply timer.",
      "Cosmetics: avatar frames, map pin colours and sticker packs.",
    ],
  },
  {
    title: "How buying works",
    items: [
      "Create a free account (email or Google), then open your account and tap Get Weekly Pass.",
      "Checkout is handled by Dodo Payments, our merchant of record. Cards, wallets and UPI are supported where available.",
      "Prices are in US dollars. Checkout may show your local currency, and applicable taxes are added at checkout.",
      "The pass starts when payment succeeds and lasts 7 days. It does not renew; buy another one after it ends if you like.",
      `Changed your mind? Full refund within ${LEGAL.refundWindowHours} hours. See the Refund Policy.`,
    ],
  },
] as const;

export default function PricingPage() {
  return (
    <LegalPage
      title="Pricing"
      icon={<Crown size={22} />}
      intro="BoredAF.lol is free to use. The optional Weekly Pass adds extra reach and fun extras for one week."
      sections={SECTIONS}
    >
      <section className="rounded-2xl border-2 border-ink bg-butter/50 p-5 shadow-pop">
        <p className="font-display text-sm font-extrabold uppercase tracking-wide text-ink">
          Weekly Pass
        </p>
        <p className="mt-1 font-display text-4xl font-extrabold tracking-tight text-ink">
          {LEGAL.passPrice}
          <span className="ml-2 text-base font-bold text-ink-soft">one-time</span>
        </p>
        <p className="mt-1 text-ink">
          7 days of perks. No subscription, no auto-renewal.
        </p>
      </section>
    </LegalPage>
  );
}
