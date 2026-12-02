import type { Metadata, Viewport } from "next";
import { Instrument_Sans, Bricolage_Grotesque, JetBrains_Mono } from "next/font/google";
import "./globals.css";
import { CookieConsent } from "@/components/CookieConsent";
import { ToastProvider } from "@/components/ToastProvider";
import { ClientObservability } from "@/components/ClientObservability";
import { GoogleAnalytics } from "@/components/GoogleAnalytics";
import { getCspNonce } from "@/lib/csp";

// Same type as overlayai.dev: Instrument Sans for text, Bricolage Grotesque for headings.
const inter = Instrument_Sans({
  variable: "--font-sans",
  subsets: ["latin"],
});

const display = Bricolage_Grotesque({
  variable: "--font-display",
  subsets: ["latin"],
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-mono",
  subsets: ["latin"],
});

const SITE_DESCRIPTION =
  "One dashboard for your competitive programming across LeetCode, Codeforces, CodeChef and HackerRank — with accepted solutions auto-synced to GitHub.";

const APP_URL = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";

// Ensures the site scales correctly on phones (device-width, not zoomed-out desktop).
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export const metadata: Metadata = {
  metadataBase: new URL(APP_URL),
  title: "Overlay — One dashboard for your competitive programming, synced to GitHub",
  description: SITE_DESCRIPTION,
  openGraph: {
    title: "Overlay — One dashboard for your competitive programming, synced to GitHub",
    description: SITE_DESCRIPTION,
    type: "website",
    siteName: "Overlay",
  },
  twitter: {
    card: "summary_large_image",
    title: "Overlay",
    description: SITE_DESCRIPTION,
  },
};

// SoftwareApplication + Organization, not LocalBusiness — Overlay has no
// physical address/hours for LocalBusiness schema to describe honestly.
// See docs/LAUNCH_20_POINT_AUDIT/17-LOCAL-BUSINESS-SCHEMA.md.
const JSON_LD = [
  {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "Overlay",
    applicationCategory: "DeveloperApplication",
    operatingSystem: "Web",
    url: APP_URL,
    description: SITE_DESCRIPTION,
    offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
  },
  {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: "Overlay",
    url: APP_URL,
    logo: `${APP_URL}/overlay-icon.png`,
  },
];

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const nonce = await getCspNonce();
  return (
    <html lang="en" className="scroll-smooth" suppressHydrationWarning>
      <head>
        {/* Apply the stored theme before first paint to avoid a light/dark flash. */}
        <script
          nonce={nonce}
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var t=localStorage.getItem('cv-theme')||'Light';var d=t==='Dark'||(t==='System'&&window.matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.setAttribute('data-theme',d?'dark':'light');}catch(e){}})();`,
          }}
        />
        <script
          type="application/ld+json"
          nonce={nonce}
          dangerouslySetInnerHTML={{ __html: JSON.stringify(JSON_LD) }}
        />
      </head>
      <body className={`${inter.variable} ${display.variable} ${jetbrainsMono.variable} antialiased`} style={{ backgroundColor: "var(--paper)" }}>
        <ToastProvider>
          {children}
        </ToastProvider>
        <GoogleAnalytics nonce={nonce} />
        <ClientObservability />
        <CookieConsent />
      </body>
    </html>
  );
}
