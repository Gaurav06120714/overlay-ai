// Anonymous usage stats for overlayai.dev's admin console (Settings → General → "Share anonymous usage stats").
// What is sent: event names (interview started/completed, AI answer, screenshot, …), counts, durations, the AI
// provider and model names, the app and macOS version, and a random install id (not a hardware id).
// Never sent: transcripts, audio, answers, questions, prompts, resume text, file names or API keys.
// The server drops anything outside its whitelist too (server/src/console/telemetry.ts).
import { app } from "electron";
import crypto from "crypto";
import fs from "fs";
import os from "os";
import path from "path";
import { SITE } from "./account";

export interface UsageEvent { name: string; props?: Record<string, string | number | boolean>; at?: number }
export interface AiCall { provider: string; model: string; ok: boolean; latencyMs: number; tokensIn?: number; tokensOut?: number; feature?: string; errorCode?: string }

let enabled = () => true;
let token = () => "";
let version = "";
const events: UsageEvent[] = [];
const ai: AiCall[] = [];
let timer: NodeJS.Timeout | undefined;

const dir = () => app.getPath("userData");
const pendingFile = () => path.join(dir(), "telemetry-pending.json");

function deviceId(): string {
  const f = path.join(dir(), "install-id");
  try { const v = fs.readFileSync(f, "utf8").trim(); if (/^[a-f0-9-]{36}$/.test(v)) return v; } catch { /* first run */ }
  const id = crypto.randomUUID();
  try { fs.writeFileSync(f, id); } catch { /* read-only: a fresh id each launch is acceptable */ }
  return id;
}

/** macOS "15.2" from the Darwin kernel version (Darwin 24 = macOS 15, 23 = 14, …). */
export function macosVersion(release = os.release()): string {
  const [major, minor] = release.split(".").map(Number);
  if (os.platform() !== "darwin" || !major) return `${os.platform()} ${release}`;
  return major >= 20 ? `macOS ${major - 9}.${minor || 0}` : `macOS 10.${major - 4}`;
}

export function initTelemetry(opts: { enabled: () => boolean; token: () => string; version: string }): void {
  enabled = opts.enabled; token = opts.token; version = opts.version;
  // Anything saved by a crash (or an offline quit) goes with the first batch.
  try {
    const saved = JSON.parse(fs.readFileSync(pendingFile(), "utf8")) as { events?: UsageEvent[]; ai?: AiCall[] };
    events.push(...(saved.events ?? []).slice(0, 200)); ai.push(...(saved.ai ?? []).slice(0, 200));
    fs.rmSync(pendingFile(), { force: true });
  } catch { /* nothing pending */ }
  // Crash reporting without changing how crashes behave: the *Monitor event only observes.
  process.on("uncaughtExceptionMonitor", (err) => { crash("main", err); persist(); });
  app.on("render-process-gone", (_e, _wc, d) => { if (d.reason !== "clean-exit") { crash("renderer", { name: d.reason, message: `exit ${d.exitCode}` }); } });
  app.on("child-process-gone", (_e, d) => { if (!["clean-exit", "killed"].includes(d.reason)) crash(d.type, { name: d.reason, message: `exit ${d.exitCode}` }); });
  app.on("before-quit", () => { void flush(); persist(); });
  timer = setInterval(() => { void flush(); }, 60_000); timer.unref();
}

export function track(name: string, props: UsageEvent["props"] = {}): void {
  if (!enabled()) return;
  events.push({ name, props, at: Date.now() });
  if (events.length > 500) events.splice(0, events.length - 500);
}

export function trackAi(call: AiCall): void {
  if (!enabled()) return;
  ai.push(call);
  if (ai.length > 500) ai.splice(0, ai.length - 500);
}

function crash(where: string, err: { name?: string; message?: string }): void {
  // Only the error class and a short reason; the server strips paths, emails and long tokens again.
  track("crash", { kind: String(err?.name || "Error").slice(0, 40), process: where });
  const last = events[events.length - 1];
  if (last?.name === "crash") (last as UsageEvent & { props: Record<string, string> }).props.reason = String(err?.message || "").replace(/\/Users\/[^/\s]+/g, "~").slice(0, 160);
}

function persist(): void {
  if (!events.length && !ai.length) return;
  try { fs.writeFileSync(pendingFile(), JSON.stringify({ events: events.slice(-200), ai: ai.slice(-200) })); } catch { /* best effort */ }
}

export async function flush(): Promise<void> {
  if (!enabled()) { events.length = 0; ai.length = 0; return; }
  if (!events.length && !ai.length) return;
  const batch = { events: events.splice(0, 50), ai: ai.splice(0, 50) };
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const t = token();
  if (t) headers.authorization = `Bearer ${t}`;
  try {
    const r = await fetch(`${SITE}/api/telemetry`, {
      method: "POST", headers, signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({ source: "mac", deviceId: deviceId(), appVersion: version, osVersion: macosVersion(), ...batch }),
    });
    if (r.status >= 500 || r.status === 429) throw new Error(String(r.status));
  } catch {
    events.unshift(...batch.events); ai.unshift(...batch.ai); // offline: try again next minute
  }
}
