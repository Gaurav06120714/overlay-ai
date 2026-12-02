import type { Request, Response, NextFunction } from 'express';
import { redis } from '../lib/redis';
import logger from '../lib/logger';
import { RateLimitError, ServiceUnavailableError } from '../utils/errors';

interface RateLimitOptions {
  windowSec: number;
  max: number;
  keyPrefix: string;
  /**
   * When Redis is unreachable:
   *  - false (default) → fail OPEN (availability first; right for read-heavy routes)
   *  - true            → fail CLOSED with 503 (right for state-mutating/abuse-prone
   *                      routes like /api/sync and /api/ingest, where the limit IS
   *                      the protection — failing open lets a burst of GitHub writes
   *                      or platform fetches through exactly when things are unhealthy).
   */
  failClosed?: boolean;
}

// Fixed-window per-user (or per-IP) rate limiter backed by Redis.
export function rateLimit({ windowSec, max, keyPrefix, failClosed = false }: RateLimitOptions) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const id = req.user?.userId ?? req.ip ?? 'anon';
      const key = `rl:${keyPrefix}:${id}`;
      const count = await redis.incr(key);
      if (count === 1) await redis.expire(key, windowSec);
      if (count > max) {
        next(new RateLimitError('Rate limit exceeded'));
        return;
      }
      next();
    } catch (err) {
      if (failClosed) {
        logger.warn({ err }, 'rate limiter error; failing CLOSED for protected route');
        next(new ServiceUnavailableError('Rate limiting temporarily unavailable — try again shortly'));
        return;
      }
      // Fail open on Redis hiccups — don't block legitimate traffic.
      logger.warn({ err }, 'rate limiter error; allowing request');
      next();
    }
  };
}

// Health/monitoring paths that must never be throttled.
const HEALTH_PATHS = new Set(['/health', '/healthz', '/metrics', '/readyz', '/livez']);

/**
 * Global per-IP baseline limiter — a DDoS/abuse backstop across ALL routes, on top of
 * the tighter per-route limiters (ingest/sync). Keyed by the real client IP (`trust
 * proxy` is set). Skips health/metrics; fails OPEN on Redis errors.
 */
export function globalRateLimit({ windowSec, max }: { windowSec: number; max: number }) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (HEALTH_PATHS.has(req.path)) { next(); return; }
    try {
      const ip = req.ip ?? 'anon';
      const key = `rl:global:${ip}`;
      const count = await redis.incr(key);
      if (count === 1) await redis.expire(key, windowSec);
      if (count > max) {
        next(new RateLimitError('Too many requests. Please slow down.'));
        return;
      }
      next();
    } catch (err) {
      logger.warn({ err }, 'global rate limiter error; allowing request');
      next();
    }
  };
}
