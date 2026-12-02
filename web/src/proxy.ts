import { NextResponse, type NextRequest } from "next/server";
import { cspEnabled } from "@/lib/csp";

// ENV-GATED Content-Security-Policy with a per-request nonce replacing
// 'unsafe-inline' in script-src. Gated by the BUILD-time flag (build with
// NEXT_PUBLIC_CSP_ENABLED=true; default OFF — see src/lib/csp.ts for why this
// can't be a runtime-only env read). Unset = no header emitted, so local dev is
// untouched. Next.js parses the 'nonce-…' token out of the request header set
// here and nonces its own framework scripts automatically; our hand-written
// inline scripts (theme init, JSON-LD, GA init) read the same value via the
// x-nonce request header. See docs/guides content-security-policy.
// Pyodide needs script-src https://cdn.jsdelivr.net + wasm-unsafe-eval and
// connect-src for its .wasm/.zip/data fetches; blob: worker-src covers the JS
// runner's Blob worker. NOTE: if FE error reporting (NEXT_PUBLIC_SENTRY_DSN) is
// enabled, append its ingest host to connect-src before turning this on.
export function proxy(request: NextRequest) {
  if (!cspEnabled()) {
    return NextResponse.next();
  }

  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const isDev = process.env.NODE_ENV === "development";
  const cspHeader = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}'${isDev ? " 'unsafe-eval'" : ""} 'wasm-unsafe-eval' https://cdn.jsdelivr.net https://www.googletagmanager.com`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https://cdn.jsdelivr.net https://www.googletagmanager.com https://www.google-analytics.com",
    "font-src 'self'",
    "connect-src 'self' https://cdn.jsdelivr.net https://www.googletagmanager.com https://www.google-analytics.com https://region1.google-analytics.com",
    "worker-src 'self' blob:",
    "frame-ancestors 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join("; ");

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", cspHeader);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", cspHeader);
  return response;
}

export const config = {
  matcher: [
    // Skip static assets and prefetches — no HTML/CSP needed there.
    {
      source: "/((?!api|_next/static|_next/image|favicon.ico).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
