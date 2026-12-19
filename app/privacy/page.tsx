import type { Metadata } from "next";
import { Lock } from "lucide-react";
import { LegalPage } from "@/components/legal-page";
import { LEGAL } from "@/lib/legal";

export const metadata: Metadata = {
  title: "Privacy Policy — BoredAF.lol",
  description:
    "What BoredAF.lol stores, how long it keeps it, and how your approximate location and chats stay private.",
  alternates: { canonical: "/privacy" },
};

const SECTIONS = [
  {
    title: "What we collect",
    items: [
      "Free chat: an anonymous session ID stored in your browser, the nickname you pick, and your confirmation that you are 18+.",
      "Optional account: your email address and password (stored hashed by our auth provider), or the email and basic profile identifier Google shares if you sign in with Google.",
      "Approximate location, only when you use People Nearby. Random Chat never asks for your location.",
      "Your approximate city and country, from your IP address, if you have not shared a location. People you chat with see this place name (not a position or distance).",
      "Chat messages, chat requests, reports and blocks you make.",
      "Weekly Pass purchases: payment ID, amount, currency, date and pass expiry. We never see or store your card or bank details; Dodo Payments handles those.",
      "Basic technical data (IP address, browser type, request logs) that our hosting providers process to run and secure the service.",
      "Usage analytics: pages you visit, buttons you tap, where you came from, device type and approximate country, collected by our own self-hosted analytics using two first-party cookies (ml_vid, ml_sid). If you have an account, these visits are linked to your account email and nickname, and to Weekly Pass purchases.",
    ],
  },
  {
    title: "How we use it",
    items: [
      "To run the service: matching you with people, showing nearby people, delivering messages and applying Weekly Pass perks.",
      "To keep people safe: rate limits, handling reports, blocking and removing abusive users.",
      "To process payments, refunds and keep records the law requires.",
      "To understand which pages and features people use and where visitors come from, so we can improve the app.",
      "We do not sell your data, show ads, or use third-party advertising or tracking services.",
    ],
  },
  {
    title: "Location privacy",
    items: [
      "Other people never see your exact position: the map shows an approximate spot, several hundred metres off, and rounded distances.",
      "Stored locations are deleted after 24 hours.",
      "To show a rough place name (like a city), your browser sends the already-approximate coordinates to BigDataCloud's reverse-geocoding service.",
      "If you never share a location, the city and country shown to people you chat with come from Cloudflare's IP geolocation and can be off.",
    ],
  },
  {
    title: "How long we keep data",
    items: [
      "Locations: 24 hours.",
      "Messages: deleted 7 days after a conversation ends. Conversation records: 30 days after they end.",
      "Inactive anonymous sessions expire automatically.",
      "Reports and blocks: kept as long as needed for safety and moderation.",
      "Payment records: kept as long as tax and accounting law requires.",
      "Account email: until you ask us to delete your account.",
    ],
  },
  {
    title: "Who we share it with",
    items: [
      "Supabase (database, authentication and realtime messaging).",
      "Cloudflare (website hosting, security, and the servers that run our self-hosted analytics).",
      "Dodo Payments (checkout, payment processing and tax, as merchant of record).",
      "Google, only if you choose Google sign-in.",
      "OpenFreeMap / OpenStreetMap map tiles, loaded by your browser.",
      "Authorities, only when the law requires it or to protect someone's safety.",
    ],
  },
  {
    title: "Your rights",
    items: [
      `You can ask us to access, correct or delete your personal data, or withdraw consent, by emailing ${LEGAL.email}. This includes rights under India's Digital Personal Data Protection Act, 2023.`,
      "You can turn off location in your browser at any time; Random Chat still works without it.",
      `Grievance contact: ${LEGAL.operator}, ${LEGAL.email}. We reply within 7 days.`,
    ],
  },
  {
    title: "Adults only",
    items: [
      "BoredAF.lol is only for people aged 18 or over. We do not knowingly collect data from anyone younger; if we learn of it, we delete the account.",
    ],
  },
  {
    title: "Changes",
    items: [
      "We may update this policy. The date at the top shows the latest version; important changes will be announced in the app.",
    ],
  },
] as const;

export default function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy Policy"
      icon={<Lock size={22} />}
      intro={`This policy explains what ${LEGAL.brand} collects, why, and the choices you have. ${LEGAL.brand} is operated by ${LEGAL.operator} (${LEGAL.country}).`}
      sections={SECTIONS}
    />
  );
}
