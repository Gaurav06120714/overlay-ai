"use client";

import { useEffect, useState } from "react";
import Script from "next/script";

const GA_ID = process.env.NEXT_PUBLIC_GA_ID;

// No-op until NEXT_PUBLIC_GA_ID is set in prod env — unset locally/CI so
// dev/test traffic never gets tracked. Also respects CookieConsent's
// accept/decline choice (`cv_cookie_consent` in localStorage) — declined or
// undecided means no analytics load.
// ponytail: consent is checked once on mount; accepting mid-session only
// starts GA on the next page load, not live. Upgrade to a consent-change
// event if that gap matters.
export function GoogleAnalytics({ nonce }: { nonce?: string }) {
  const [consented, setConsented] = useState(false);
  useEffect(() => {
    try {
      setConsented(localStorage.getItem("cv_cookie_consent") === "accepted");
    } catch {
      /* storage blocked — default to no tracking */
    }
  }, []);

  if (!GA_ID || !consented) return null;
  return (
    <>
      <Script src={`https://www.googletagmanager.com/gtag/js?id=${GA_ID}`} strategy="afterInteractive" nonce={nonce} />
      <Script id="ga-init" strategy="afterInteractive" nonce={nonce}>
        {`
          window.dataLayer = window.dataLayer || [];
          function gtag(){dataLayer.push(arguments);}
          gtag('js', new Date());
          gtag('config', '${GA_ID}', { anonymize_ip: true });
        `}
      </Script>
    </>
  );
}
