import React from "react";

/**
 * Shimmer skeleton block — reuses the `cmd-shimmer` keyframes already in globals.css,
 * so loading states feel like content is arriving instead of a bare "Loading…" text.
 */
export function Skeleton({
  w = "100%",
  h = 14,
  r = 8,
  style,
}: {
  w?: number | string;
  h?: number | string;
  r?: number;
  style?: React.CSSProperties;
}) {
  return (
    <div
      aria-hidden="true"
      style={{
        width: w,
        height: h,
        borderRadius: r,
        background: "linear-gradient(90deg,var(--paper) 25%,#efe9de 50%,var(--paper) 75%)",
        backgroundSize: "200% 100%",
        animation: "cmd-shimmer 1.2s infinite",
        ...style,
      }}
    />
  );
}

/** A panel-shaped skeleton with a title bar and a few rows — for list/detail loading. */
export function SkeletonPanel({ rows = 3 }: { rows?: number }) {
  return (
    <div className="panel">
      <Skeleton w={120} h={16} style={{ marginBottom: 16 }} />
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12 }}>
          <Skeleton w={32} h={32} r={10} />
          <div style={{ flex: 1 }}>
            <Skeleton w="60%" h={13} style={{ marginBottom: 6 }} />
            <Skeleton w="40%" h={11} />
          </div>
        </div>
      ))}
    </div>
  );
}
