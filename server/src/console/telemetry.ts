// Product usage events. Privacy rules, enforced here and not by the clients:
//  • only known event names are stored;
//  • props are flat and whitelisted per key: numbers, booleans, and short plain labels (model names, versions);
//  • anything that could carry content (transcripts, answers, prompts, resumes, keys, file names, URLs) is dropped.
import { Request } from 'express';
import { adminPrisma } from '../lib/prisma';
import logger from '../lib/logger';

export const EVENT_NAMES = [
  'app_open', 'app_quit', 'interview_started', 'interview_completed', 'ai_answer', 'practice_started',
  'practice_completed', 'resume_uploaded', 'screenshot_taken', 'extension_problem', 'feature_used',
  'update_available', 'update_installed', 'update_failed', 'crash', 'sign_in', 'settings_changed',
  'web_practice_started', 'web_practice_completed', 'download_clicked', 'extension_installed', 'answer_evaluated',
] as const;
const NAMES = new Set<string>(EVENT_NAMES);

const PROP_KEYS = new Set([
  'provider', 'model', 'mode', 'language', 'durationSec', 'answers', 'questions', 'latencyMs', 'ok', 'errorCode',
  'pages', 'sizeKb', 'feature', 'from', 'to', 'stt', 'kind', 'source', 'platform', 'arch', 'count', 'score',
  'version', 'reason', 'process', 'screen', 'tokensIn', 'tokensOut',
]);
const CONTENT = /transcript|answer_text|prompt|resume_text|content|message|stack|key|token_value|secret|password|email|url|path|file|name/i;
const LABEL = /^[\w.\-:/@+ ]{0,64}$/;

export function sanitizeProps(raw: unknown): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>).slice(0, 20)) {
    if (!PROP_KEYS.has(k)) continue;
    if (typeof v === 'number' && Number.isFinite(v)) out[k] = Math.round(v * 100) / 100;
    else if (typeof v === 'boolean') out[k] = v;
    else if (typeof v === 'string' && LABEL.test(v) && !CONTENT.test(v) && !/https?:|@|\\|\/Users\//.test(v)) out[k] = v.slice(0, 64);
  }
  return out;
}

/** Crash reports keep only an error class and a short, path-free reason. */
export function sanitizeCrash(raw: unknown): Record<string, string> {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const scrub = (s: unknown, n: number) => String(s ?? '').replace(/\/Users\/[^/\s]+/g, '~').replace(/[\w.+-]+@[\w.-]+/g, '<email>')
    .replace(/https?:\/\/\S+/g, '<url>').replace(/[A-Za-z0-9_-]{32,}/g, '<redacted>').slice(0, n);
  return { kind: scrub(r.kind, 40), reason: scrub(r.reason, 160), where: scrub(r.where, 120), process: scrub(r.process, 20) };
}

/** Country: CDN header when present, otherwise the region in the browser's language (en-IN → IN). */
export function countryOf(req: Request): string | null {
  const h = (req.headers['cf-ipcountry'] || req.headers['x-vercel-ip-country'] || req.headers['x-country-code']) as string | undefined;
  if (h && /^[A-Z]{2}$/i.test(h) && h.toUpperCase() !== 'XX') return h.toUpperCase();
  const m = String(req.headers['accept-language'] || '').match(/^[a-z]{2,3}-([A-Z]{2})\b/i);
  return m ? m[1].toUpperCase() : null;
}

export interface IncomingEvent { name?: unknown; props?: unknown; at?: unknown }

export async function recordEvents(
  events: IncomingEvent[], meta: { userId?: string | null; deviceId?: string | null; source: string; appVersion?: string | null; osVersion?: string | null; country?: string | null },
): Promise<number> {
  const clean = (v: unknown, n: number) => (typeof v === 'string' && LABEL.test(v) ? v.slice(0, n) : null);
  const rows = events.slice(0, 50).filter((e) => typeof e?.name === 'string' && NAMES.has(e.name)).map((e) => {
    const at = typeof e.at === 'number' && Math.abs(Date.now() - e.at) < 7 * 86400_000 ? new Date(e.at) : new Date();
    const props = e.name === 'crash' ? sanitizeCrash(e.props) : sanitizeProps(e.props);
    return {
      name: e.name as string, userId: meta.userId ?? null, deviceId: clean(meta.deviceId, 64), source: clean(meta.source, 16) || 'web',
      appVersion: clean(meta.appVersion, 24), osVersion: clean(meta.osVersion, 32), country: meta.country ?? null, props, createdAt: at,
    };
  });
  if (!rows.length) return 0;
  await adminPrisma.productEvent.createMany({ data: rows });
  return rows.length;
}

/** Fire-and-forget event from server code (never throws). */
export function serverEvent(name: (typeof EVENT_NAMES)[number], userId: string | null, props: Record<string, unknown> = {}): void {
  recordEvents([{ name, props }], { userId, source: 'server' }).catch((err) => logger.debug({ err }, 'event write failed'));
}

// ── Daily activity (DAU/WAU/MAU, retention) ───────────────────────────────────
const seenToday = new Map<string, string>(); // userId → yyyy-mm-dd already written by this process
export function recordActivityDay(userId: string, req?: Request): void {
  // Never throws: analytics must not be able to break the request it rides on (auth middleware calls this).
  try {
    const day = new Date().toISOString().slice(0, 10);
    if (seenToday.get(userId) === day) return;
    seenToday.set(userId, day);
    if (seenToday.size > 50_000) seenToday.clear();
    const country = req ? countryOf(req) : null;
    Promise.resolve(adminPrisma.$executeRaw`INSERT INTO user_activity_days ("userId", day, country) VALUES (${userId}, ${day}::date, ${country})
      ON CONFLICT ("userId", day) DO NOTHING`).catch(() => seenToday.delete(userId));
    if (country) Promise.resolve(adminPrisma.user.updateMany({ where: { id: userId, country: null }, data: { country } })).catch(() => {});
  } catch (err) {
    logger.debug({ err }, 'activity day write failed');
  }
}
