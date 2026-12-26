import type { Metadata, Viewport } from "next";
import Script from "next/script";
import {
  Bricolage_Grotesque,
  DM_Mono,
  DM_Sans,
} from "next/font/google";
import "./globals.css";
import { Providers } from "@/components/providers";

const displayFont = Bricolage_Grotesque({
  variable: "--font-bricolage",
  subsets: ["latin"],
});

const sansFont = DM_Sans({
  variable: "--font-dm-sans",
  subsets: ["latin"],
});

const monoFont = DM_Mono({
  variable: "--font-dm-mono",
  subsets: ["latin"],
  weight: ["400", "500"],
});

export const metadata: Metadata = {
  // Absolute URLs for the share image (app/opengraph-image.png).
  metadataBase: new URL("https://boredaf.lol"),
  applicationName: "BoredAF.lol",
  title: "Bored as F*ck? Chat with strangers nearby | BoredAF.lol",
  description:
    "Text chat with strangers nearby or at random. Free and anonymous, with no signup or download. Report and block in every chat. Adults 18+ only.",
  // Pages with their own canonical override this; app screens fall back to the homepage.
  alternates: { canonical: "/" },
  openGraph: { siteName: "BoredAF.lol", type: "website" },
  twitter: { card: "summary_large_image" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // Android: shrink the page when the keyboard opens (iPhone: see the chat page).
  interactiveWidget: "resizes-content",
  themeColor: "#fff7ec",
};

// Structured data for search engines and AI assistants (every page).
const SITE = "https://boredaf.lol";
const DESCRIPTION =
  "Free, anonymous text chat with strangers nearby or at random. No signup, no download. Adults 18+ only.";
const jsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": `${SITE}/#organization`,
      name: "BoredAF.lol",
      url: SITE,
      logo: `${SITE}/apple-icon.png`,
      description: DESCRIPTION,
    },
    {
      "@type": "WebSite",
      "@id": `${SITE}/#website`,
      name: "BoredAF.lol",
      url: SITE,
      description: DESCRIPTION,
      publisher: { "@id": `${SITE}/#organization` },
    },
    {
      "@type": "WebApplication",
      name: "BoredAF.lol",
      url: SITE,
      description: DESCRIPTION,
      applicationCategory: "SocialNetworkingApplication",
      operatingSystem: "Web",
      publisher: { "@id": `${SITE}/#organization` },
      offers: [
        { "@type": "Offer", name: "Free chat", price: "0", priceCurrency: "USD" },
        {
          "@type": "Offer",
          name: "Weekly Pass (one-time, 7 days)",
          price: "2.99",
          priceCurrency: "USD",
        },
      ],
    },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${displayFont.variable} ${sansFont.variable} ${monoFont.variable} h-full antialiased`}
    >
      <body
        suppressHydrationWarning
        className="flex min-h-full flex-col bg-cream font-sans text-ink"
      >
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c"),
          }}
        />
        <Providers>{children}</Providers>
        <Script
          defer
          data-website-id="2n6s1i223u0s4n2o"
          src="https://st-stats.ankitsharma-dv.workers.dev/js/script.js"
          strategy="afterInteractive"
        />
      </body>
    </html>
  );
}
