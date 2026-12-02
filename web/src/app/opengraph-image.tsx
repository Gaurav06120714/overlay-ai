import { ImageResponse } from "next/og";

export const alt = "Overlay — One dashboard for your competitive programming, synced to GitHub";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function Image() {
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
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <div
            style={{
              width: 64,
              height: 64,
              borderRadius: 16,
              background: "#2B45D4",
              color: "#fff",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 28,
              fontWeight: 800,
            }}
          >
            CV
          </div>
          <div style={{ fontSize: 64, fontWeight: 800, color: "#1a160f" }}>Overlay</div>
        </div>
        <div style={{ fontSize: 28, color: "#6f6a5f", marginTop: 20, maxWidth: 820, textAlign: "center", display: "flex" }}>
          Your competitive programming, unified — and synced to GitHub
        </div>
      </div>
    ),
    { ...size },
  );
}
