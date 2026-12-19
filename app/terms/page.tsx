import type { Metadata } from "next";
import { FileText } from "lucide-react";
import { LegalPage } from "@/components/legal-page";
import { LEGAL } from "@/lib/legal";

export const metadata: Metadata = {
  title: "Terms of Service — BoredAF.lol",
  description:
    "The rules for using BoredAF.lol: adults 18+ only, respectful anonymous chat, and how the optional Weekly Pass works.",
  alternates: { canonical: "/terms" },
};

const SECTIONS = [
  {
    title: "Who can use BoredAF.lol",
    items: [
      "You must be at least 18 years old. By using the service you confirm that you are.",
      "You may use it without an account. If you create one, keep your login details safe; you are responsible for activity on your account.",
    ],
  },
  {
    title: "What the service is",
    items: [
      "BoredAF.lol lets you chat with strangers nearby or at random. Conversations are temporary and close automatically.",
      "We do not verify who people are. Be careful about what you share and whom you meet; any meeting offline is at your own risk.",
      "The service is provided as is. Features, limits and availability may change, and it may sometimes be unavailable.",
    ],
  },
  {
    title: "Rules",
    items: [
      "No harassment, threats, hate speech or bullying.",
      "No sexual content involving minors, and no non-consensual or illegal content of any kind.",
      "No spam, scams, advertising, or attempts to get money or personal data from others.",
      "No sharing other people's personal information.",
      "No impersonation, bots, or attempts to break, overload or get around the service's limits and security.",
      "We may remove content, end chats, and suspend or ban anyone who breaks these rules, with or without notice.",
    ],
  },
  {
    title: "Your content",
    items: [
      "You are responsible for the messages you send. You keep ownership of them and give us permission to store and deliver them as needed to run the service.",
      "Messages are deleted automatically as described in the Privacy Policy. Reported content may be reviewed to keep the service safe.",
    ],
  },
  {
    title: "Weekly Pass",
    items: [
      `The Weekly Pass costs ${LEGAL.passPrice} (plus any applicable tax) as a one-time payment and gives you the listed perks for 7 days from purchase. It does not auto-renew.`,
      "Payments are processed by Dodo Payments, which acts as merchant of record and handles checkout, payment and tax. Their terms also apply to your purchase.",
      "A pass is personal to your account and cannot be transferred. It does not exempt you from these rules.",
      `Refunds follow our Refund Policy: full refund within ${LEGAL.refundWindowHours} hours of purchase.`,
      "We may change pass perks or prices for future purchases; a pass you already bought keeps working until it ends.",
    ],
  },
  {
    title: "Liability",
    items: [
      "We are not responsible for what other users say or do, on or off the service.",
      "To the extent the law allows, we are not liable for indirect or consequential losses, and our total liability to you is limited to the amount you paid us in the 30 days before the claim.",
      "Nothing in these terms limits rights you have under consumer protection law that cannot be waived.",
    ],
  },
  {
    title: "Changes and ending",
    items: [
      "We may update these terms. The date at the top shows the latest version; if you keep using the service after an update, the new terms apply.",
      "You can stop using the service at any time and ask us to delete your account.",
    ],
  },
  {
    title: "Governing law",
    items: [
      `These terms are governed by the laws of ${LEGAL.country}. Disputes are subject to the courts of ${LEGAL.country}.`,
    ],
  },
] as const;

export default function TermsPage() {
  return (
    <LegalPage
      title="Terms of Service"
      icon={<FileText size={22} />}
      intro={`These terms are an agreement between you and ${LEGAL.operator} (${LEGAL.country}), who operates ${LEGAL.brand}. By using the service, you accept them.`}
      sections={SECTIONS}
    />
  );
}
