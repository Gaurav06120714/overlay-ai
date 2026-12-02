import { NextResponse } from "next/server";

// Runtime socket URL — read server-side so it works WITHOUT rebuilding the client
// bundle (NEXT_PUBLIC_* vars are baked at build time; this is not). Set SOCKET_URL
// (or NEXT_PUBLIC_SOCKET_URL) on the frontend service to the backend's public origin.
export const dynamic = "force-dynamic";

export function GET() {
  const url = process.env.SOCKET_URL || process.env.NEXT_PUBLIC_SOCKET_URL || "";
  return NextResponse.json({ url });
}
