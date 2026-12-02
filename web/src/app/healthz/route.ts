import { NextResponse } from "next/server";

// Lightweight public keep-alive endpoint for UptimeRobot (prevents Render free-tier sleep).
// Doesn't render the app or hit the backend — just proves this service is awake.
export const dynamic = "force-dynamic";

export function GET() {
  return NextResponse.json({ status: "ok", service: "web-frontend", timestamp: new Date().toISOString() });
}
