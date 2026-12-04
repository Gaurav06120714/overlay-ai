import type { NextConfig } from "next";

// Static pages of the Overlay website (../docs/<name>.html, copied into public/ at build).
const SITE_PAGES = ["features", "coding-hub", "download", "faq", "app", "privacy", "terms"];

const nextConfig: NextConfig = {
  // Hide the built-in Next.js dev badge (the black circle/triangle in the corner) so it
  // doesn't get mistaken for Overlay branding. Only affects `npm run dev`.
  devIndicators: false,

  // The Overlay website (../docs, copied into public/ by predev/prebuild) is the home page and
  // owns the privacy and terms pages, so the whole site lives on one origin with one sign-in.
  // Clean addresses: /features serves features.html, and old .html links redirect to the clean one.
  async rewrites() {
    return [
      { source: "/", destination: "/index.html" },
      ...SITE_PAGES.map((p) => ({ source: `/${p}`, destination: `/${p}.html` })),
    ];
  },
  async redirects() {
    return [
      { source: "/index.html", destination: "/", permanent: true },
      // Retired pages. The app's "What's new" link still opens /whats-new, so it lands on Features.
      { source: "/extension", destination: "/features", permanent: true },
      { source: "/extension.html", destination: "/features", permanent: true },
      { source: "/whats-new", destination: "/features", permanent: true },
      { source: "/whats-new.html", destination: "/features", permanent: true },
      ...SITE_PAGES.map((p) => ({ source: `/${p}.html`, destination: `/${p}`, permanent: true })),
    ];
  },

  // Compile-time constant consumed by src/lib/csp.ts. Kept as an internal name so the
  // public NEXT_PUBLIC_ flag keeps its meaning while the value lands in every bundle
  // exactly once at build time. See src/lib/csp.ts for why the gate must be a build-
  // time decision, not a per-request env read.
  env: {
    CSP_BUILD_ENABLED:
      process.env.NEXT_PUBLIC_CSP_ENABLED === "true" ? "true" : "",
  },

  // Lean production image for Docker/Fly (bundles a minimal Node server).
  // Required: the Dockerfile copies `.next/standalone` — without this, `next build`
  // never produces that folder and the Docker COPY fails ("Exited with status 1").
  output: "standalone",

  // Same-origin proxy for deployment: the browser only ever talks to this frontend's origin,
  // so the session cookies + CSRF work with no cross-domain headaches. This is done with RUNTIME
  // route handlers (src/app/api/[...path] and src/app/gitapi/[...path]) — NOT next.config
  // rewrites, which resolve at BUILD time when BACKEND_URL/GIT_URL (fromService.hostport) don't
  // exist yet, so the proxy silently 404'd in prod. See src/utils/proxy.ts and docs/DEPLOY.md.

  // ENV-GATED Content-Security-Policy — default OFF so local dev / current prod is untouched.
  // Enable at runtime with CSP_ENABLED=true once validated against prod traffic (legacy
  // NEXT_PUBLIC_CSP_ENABLED=true still honored — see src/lib/csp.ts for the naming caveat).
  // Lives in src/proxy.ts which emits a per-request nonce CSP; Next.js nonces its own
  // framework scripts from that header, and our inline theme/JSON-LD/GA-init scripts get
  // the same nonce threaded through. See src/proxy.ts for the directive rundown.
};

export default nextConfig;
