import Link from "next/link";

export const metadata = {
  title: "Cookies — Overlay",
  description:
    "How Overlay uses cookies and local storage: session cookies, CSRF protection, consent preference, and optional analytics.",
};

export default function CookiesPage() {
  return (
    <main style={{ maxWidth: 720, margin: "0 auto", padding: "48px 24px 80px", lineHeight: 1.7 }}>
      <Link href="/" style={{ fontSize: 13, color: "var(--brand-d)" }}>← Overlay</Link>
      <h1 style={{ marginTop: 16 }}>Cookies</h1>
      <p style={{ color: "var(--muted)" }}><em>Last updated: August 2026</em></p>

      <p>
        Overlay uses a small number of cookies (and one local-storage key) to keep you signed in,
        protect your session, and remember your preferences. We do not use advertising or
        cross-site tracking cookies.
      </p>

      <h2>Session cookies</h2>
      <p>
        When you sign in, the backend sets two httpOnly cookies: <code>cv_access</code> (short-lived
        access token) and <code>cv_refresh</code> (longer-lived refresh token). &quot;httpOnly&quot;
        means JavaScript running in your browser cannot read them — they are sent only to the Overlay
        API over HTTPS. These are strictly necessary; without them you could not stay signed in.
      </p>

      <h2>CSRF cookie</h2>
      <p>
        A non-httpOnly <code>csrf-token</code> cookie is paired with the session for double-submit
        cross-site-request-forgery protection. It contains no personal data and is only meaningful
        alongside the session it protects.
      </p>

      <h2>Consent preference</h2>
      <p>
        Your answer to the cookie banner is stored in your browser&apos;s local storage under{" "}
        <code>cv_cookie_consent</code> so we don&apos;t ask you again. This is not a cookie and never
        leaves your device. Clearing your browser storage resets it.
      </p>

      <h2>Analytics</h2>
      <p>
        Google Analytics (<code>_ga</code>/<code>_ga_*</code> cookies) loads only if you accept the
        banner <em>and</em> analytics is enabled in our environment. If you decline, or analytics is
        not enabled, no analytics cookies are set. We don&apos;t use any other third-party marketing
        or tracking scripts.
      </p>

      <h2>Controlling cookies</h2>
      <p>
        You can sign out (which clears the session cookies), decline the consent banner, or clear
        cookies and site data for this site from your browser settings at any time. Blocking the
        session cookies will sign you out. See also our{" "}
        <Link href="/privacy">Privacy Policy</Link>.
      </p>

      <h2>Contact</h2>
      <p>
        Questions about this page: <a href="mailto:gauravganeshteegulla@gmail.com">gauravganeshteegulla@gmail.com</a>.
      </p>
    </main>
  );
}
