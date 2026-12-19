import type { Metadata } from "next";
import { ReceiptText } from "lucide-react";
import { LegalPage } from "@/components/legal-page";
import { LEGAL } from "@/lib/legal";

export const metadata: Metadata = {
  title: "Refund & Cancellation Policy — BoredAF.lol",
  description:
    "Refunds and cancellations for the BoredAF.lol Weekly Pass, a one-time 7-day purchase with no auto-renewal.",
  alternates: { canonical: "/refunds" },
};

const SECTIONS = [
  {
    title: `${LEGAL.refundWindowHours}-hour refund`,
    items: [
      `You can get a full refund of a Weekly Pass if you ask within ${LEGAL.refundWindowHours} hours of buying it, for any reason.`,
      "When a refund is issued, we may end the pass on your account.",
    ],
  },
  {
    title: "Charging mistakes",
    items: [
      "Charged twice, charged but no pass activated, or charged for a payment that failed? We refund these at any time, not only within the refund window.",
    ],
  },
  {
    title: "After the refund window",
    items: [
      `After ${LEGAL.refundWindowHours} hours, passes are not refundable, except for charging mistakes above or where the law requires a refund.`,
      "Accounts suspended for breaking the Terms of Service are not refunded, except where the law requires it.",
    ],
  },
  {
    title: "How to request a refund",
    items: [
      `Email ${LEGAL.email} from, or mentioning, the email address of your BoredAF.lol account. Include your payment receipt or payment ID if you have it.`,
      "We reply within 2 business days. Approved refunds are issued through Dodo Payments to your original payment method; banks usually take 5–10 business days to show them.",
    ],
  },
  {
    title: "Cancellation",
    items: [
      "The Weekly Pass is a one-time purchase, not a subscription. It never renews, so there is nothing to cancel.",
      "You can stop using BoredAF.lol at any time. To delete your account, email us.",
    ],
  },
] as const;

export default function RefundsPage() {
  return (
    <LegalPage
      title="Refund & Cancellation"
      icon={<ReceiptText size={22} />}
      intro={`This policy covers the Weekly Pass (${LEGAL.passPrice}, one-time, 7 days). Payments are processed by Dodo Payments, our merchant of record.`}
      sections={SECTIONS}
    />
  );
}
