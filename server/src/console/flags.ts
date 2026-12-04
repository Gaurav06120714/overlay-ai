// Feature flags and remote config. Evaluation is pure and deterministic; reads are cached.
// Safe defaults: an unknown flag is OFF, and if the database is unreachable the last known values are used
// (or every flag reads OFF / no maintenance), so the product keeps working without the console.
import crypto from 'crypto';
import { adminPrisma } from '../lib/prisma';
import logger from '../lib/logger';

export interface Flag {
  key: string; enabled: boolean; description?: string | null; killSwitch: boolean; rolloutPercent: number;
  plans: string[]; userIds: string[]; betaOnly: boolean; clients: string[]; startsAt: Date | null; endsAt: Date | null;
}
export interface FlagContext { userId?: string | null; plan?: string | null; betaTester?: boolean; client?: string | null; now?: Date }

/** 0–99, stable for a person and flag, so a 20% rollout keeps the same 20%. */
export function bucket(key: string, id: string): number {
  return crypto.createHash('sha256').update(`${key}:${id}`).digest().readUInt32BE(0) % 100;
}

export function evaluate(f: Flag, ctx: FlagContext): boolean {
  const now = ctx.now ?? new Date();
  if (f.killSwitch || !f.enabled) return false;
  if (f.startsAt && now < f.startsAt) return false;
  if (f.endsAt && now >= f.endsAt) return false;
  if (f.clients.length && (!ctx.client || !f.clients.includes(ctx.client))) return false;
  if (ctx.userId && f.userIds.includes(ctx.userId)) return true; // explicit allow-list wins over plan/beta/percent
  if (f.betaOnly && !ctx.betaTester) return false;
  if (f.plans.length && !f.plans.includes(ctx.plan || 'free')) return false;
  if (f.rolloutPercent >= 100) return true;
  if (f.rolloutPercent <= 0) return false;
  if (!ctx.userId) return false; // anonymous visitors only see fully rolled-out flags
  return bucket(f.key, ctx.userId) < f.rolloutPercent;
}

let cache: { at: number; flags: Flag[] } | null = null;
export async function allFlags(): Promise<Flag[]> {
  if (cache && Date.now() - cache.at < 15_000) return cache.flags;
  try {
    const flags = (await adminPrisma.featureFlag.findMany({ orderBy: { key: 'asc' } })) as Flag[];
    cache = { at: Date.now(), flags };
    return flags;
  } catch (err) {
    logger.warn({ err }, 'flags read failed; using last known (or all off)');
    return cache?.flags ?? [];
  }
}
export const clearFlagCache = () => { cache = null; };

export async function flagsFor(ctx: FlagContext): Promise<Record<string, boolean>> {
  const out: Record<string, boolean> = {};
  for (const f of await allFlags()) out[f.key] = evaluate(f, ctx);
  return out;
}

export async function isEnabled(key: string, ctx: FlagContext = {}): Promise<boolean> {
  const f = (await allFlags()).find((x) => x.key === key);
  return f ? evaluate(f, ctx) : false;
}
