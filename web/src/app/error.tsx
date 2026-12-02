"use client";

// Route-segment error boundary (branded fallback for unexpected runtime errors).
// Next 16 passes `unstable_retry` to re-render the failed segment — verified
// against this repo's bundled docs (node_modules/next/dist/docs), since the older
// `reset` prop no longer exists.

import { useEffect } from "react";

export default function AppError({
  error,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  useEffect(() => {
    // Surface for local debugging; the env-gated client reporter picks it up in prod.
    console.error("[app-error]", error);
  }, [error]);

  return (
    <div style={{ minHeight: "60vh", display: "grid", placeItems: "center", textAlign: "center", padding: 24 }}>
      <div>
        <div style={{ fontSize: 13, fontWeight: 700, color: "var(--rose-d)", letterSpacing: 1 }}>
          Something broke
        </div>
        <h1 style={{ fontSize: 24, margin: "8px 0" }}>This page hit an unexpected error</h1>
        <p style={{ color: "var(--muted)", marginBottom: 20 }}>
          Your data is safe — the failure was on this screen only.
        </p>
        <div style={{ display: "flex", gap: 10, justifyContent: "center" }}>
          <button type="button" className="btn btn-primary" onClick={() => unstable_retry()}>
            Try again
          </button>
          <a href="/dashboard" className="btn">
            Back to Dashboard
          </a>
        </div>
      </div>
    </div>
  );
}
