import { redis } from '../lib/redis';
import logger from '../lib/logger';

/*
 * Lightweight first-party funnel analytics — no third-party tracker, no PII.
 *
 * Counts a fixed set of funnel events in Redis (a total + a per-day bucket), so
 * you can see how users move signup -> connect -> pricing -> upgrade without
 * bolting on GA/PostHog. Aggregate counts only; we never store who did what.
 */

// Fixed allowlist so arbitrary client input can't explode the Redis keyspace.
export const FUNNEL_EVENTS = [
  'signup',
  'connect_platform',
  'sync_started',
  'view_pricing',
  'upgrade_click',
] as const;
export type FunnelEvent = (typeof FUNNEL_EVENTS)[number];

const DAY_TTL_SEC = 90 * 24 * 60 * 60; // keep daily buckets for 90 days

function isFunnelEvent(x: unknown): x is FunnelEvent {
  return typeof x === 'string' && (FUNNEL_EVENTS as readonly string[]).includes(x);
}

function today(): string {
  return new Date().toISOString().slice(0, 10); // YYYY-MM-DD (UTC)
}

export class AnalyticsService {
  /** Record one funnel event. Ignores unknown events; never throws into the request. */
  static async track(event: string): Promise<boolean> {
    if (!isFunnelEvent(event)) return false;
    try {
      const dayKey = `funnel:${event}:${today()}`;
      await redis.incr(`funnel:${event}:total`);
      const n = await redis.incr(dayKey);
      if (n === 1) await redis.expire(dayKey, DAY_TTL_SEC);
      return true;
    } catch (err) {
      logger.warn({ err, event }, 'analytics track failed');
      return false;
    }
  }

  /** Funnel totals (+ today) for every stage, in funnel order. */
  static async summary(): Promise<{ event: FunnelEvent; total: number; today: number }[]> {
    const day = today();
    const out: { event: FunnelEvent; total: number; today: number }[] = [];
    for (const event of FUNNEL_EVENTS) {
      let total = 0;
      let todayCount = 0;
      try {
        total = Number(await redis.get(`funnel:${event}:total`)) || 0;
        todayCount = Number(await redis.get(`funnel:${event}:${day}`)) || 0;
      } catch {
        /* Redis down — report zeros rather than failing the whole summary */
      }
      out.push({ event, total, today: todayCount });
    }
    return out;
  }
}
