import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Safety & Privacy — BoredAF.lol",
  description:
    "How BoredAF.lol keeps chats safe: approximate locations only, messages deleted after 7 days, contact details hidden, and one-tap report and block.",
  alternates: { canonical: "/safety" },
};

export default function SafetyLayout({ children }: { children: ReactNode }) {
  return children;
}
