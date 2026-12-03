import { ImageResponse } from "next/og";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const API_URL = process.env.INTERNAL_API_URL || process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api"; // server-side: needs an absolute address

export default async function Image({ params }: { params: Promise<{ username: string }> }) {
  const { username } = await params;

  let displayName = username;
  let totalSolved: number | undefined;

  try {
    const res = await fetch(`${API_URL}/public/${username}`, { next: { revalidate: 900 } });
    if (res.ok) {
      const data = await res.json();
      displayName = data?.user?.displayName || username;
      totalSolved = data?.stats?.totalSolved;
    }
  } catch {
    // API unreachable — fall back to handle-only card
  }

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          alignItems: "center",
          background: "#f8f6f1",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ fontSize: 56, fontWeight: 800, color: "#1a160f", display: "flex" }}>{displayName}</div>
        <div style={{ fontSize: 24, color: "#6f6a5f", marginTop: 8, display: "flex" }}>@{username} on Overlay</div>
        {typeof totalSolved === "number" && totalSolved > 0 && (
          <div
            style={{
              marginTop: 32,
              display: "flex",
              alignItems: "baseline",
              gap: 12,
              padding: "16px 32px",
              borderRadius: 16,
              background: "#fdeae4",
            }}
          >
            <span style={{ fontSize: 56, fontWeight: 800, color: "#d8431f" }}>{totalSolved.toLocaleString()}</span>
            <span style={{ fontSize: 24, color: "#d8431f" }}>problems solved</span>
          </div>
        )}
      </div>
    ),
    { ...size },
  );
}
