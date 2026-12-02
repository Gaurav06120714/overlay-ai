"use client";

// Last-resort boundary: catches errors thrown by the ROOT layout itself, which
// segment-level error.tsx cannot reach. Must render its own <html>/<body>.

import { useEffect } from "react";

export default function GlobalError({
  error,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  useEffect(() => {
    console.error("[global-error]", error);
  }, [error]);

  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "grid",
          placeItems: "center",
          background: "#F5F6F8",
          fontFamily: "Inter, system-ui, sans-serif",
          textAlign: "center",
        }}
      >
        <div>
          <div style={{ fontSize: 13, fontWeight: 700, color: "#2B45D4", letterSpacing: 1 }}>
            Overlay
          </div>
          <h1 style={{ fontSize: 24, color: "#1c1917" }}>Something went wrong</h1>
          <p style={{ color: "#78716c", marginBottom: 20 }}>
            The app failed to start on this device. Please try again.
          </p>
          <button
            type="button"
            onClick={() => unstable_retry()}
            style={{
              background: "#2B45D4",
              color: "#fff",
              border: "none",
              borderRadius: 10,
              padding: "10px 18px",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Try again
          </button>
        </div>
      </body>
    </html>
  );
}
