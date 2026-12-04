// Console-controlled settings (AppSetting rows) with a short cache and safe defaults when the DB is unreachable.
import { adminPrisma } from '../lib/prisma';
import logger from '../lib/logger';

const cache = new Map<string, { at: number; value: unknown }>();
const TTL = 15_000;

export interface Maintenance { enabled: boolean; mode: 'read_only' | 'full'; message: string; endsAt?: string | null }
export interface Release { latestVersion?: string; minVersion?: string; notes?: string; downloadUrl?: string; publishedAt?: string }
export const DEFAULTS: Record<string, unknown> = {
  maintenance: { enabled: false, mode: 'read_only', message: '' } satisfies Maintenance,
  release: {} satisfies Release,
  security: { require2fa: false },
};

export async function getSetting<T>(key: string, fallback?: T): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.value as T;
  const dflt = (fallback ?? DEFAULTS[key] ?? null) as T;
  try {
    const row = await adminPrisma.appSetting.findUnique({ where: { key } });
    const value = (row ? { ...(dflt as object), ...(row.value as object) } : dflt) as T;
    cache.set(key, { at: Date.now(), value });
    return value;
  } catch (err) {
    // Safe default: if settings can't be read, behave as if nothing was switched (no maintenance, no gates).
    logger.warn({ err, key }, 'setting read failed; using default');
    return (hit?.value as T) ?? dflt;
  }
}

export async function setSetting<T>(key: string, value: T, by?: string): Promise<{ before: T; after: T }> {
  const before = await getSetting<T>(key);
  const json = JSON.parse(JSON.stringify(value));
  await adminPrisma.appSetting.upsert({ where: { key }, create: { key, value: json, updatedBy: by }, update: { value: json, updatedBy: by } });
  cache.delete(key);
  return { before, after: await getSetting<T>(key) };
}

export const clearSettingsCache = () => cache.clear();
