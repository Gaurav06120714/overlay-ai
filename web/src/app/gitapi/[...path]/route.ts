// Runtime same-origin proxy: /gitapi/* → BACKEND_URL/gitapi/* (solved problems + GitHub sync, served by the same
// server). The Overlay app reads your solutions here with its sign-in token. See src/utils/proxy.ts.
import { NextRequest } from "next/server";
import { proxyTo } from "@/utils/proxy";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

async function handler(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  return proxyTo(req, process.env.BACKEND_URL, `gitapi/${path.map(encodeURIComponent).join("/")}`);
}

export const GET = handler;
export const POST = handler;
export const PUT = handler;
export const PATCH = handler;
export const DELETE = handler;
