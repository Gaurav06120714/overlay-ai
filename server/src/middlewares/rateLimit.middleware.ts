import type { Request, Response, NextFunction } from 'express';
import { redis } from '../lib/redis';
import logger from './../lib/logger';

interface RateLimitOptions {
  windowSec: number;
  max: number;
  keyPrefix: string;
}

// Fixed-window rate limiter backed by Redis. Keyed by authenticated user when available,
// otherwise by client IP — so it protects the public auth endpoints (magic-link, OAuth
// exchange) from abuse/enumeration. Fails OPEN on Redis errors so a cache hiccup never
// locks out legitimate users.
export function rateLimit({ windowSec, max, keyPrefix }: RateLimitOptions) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const id = (req as { user?: { userId?: string } }).user?.userId ?? req.ip ?? 'anon';
      const key = `rl:${keyPrefix}:${id}`;
      const count = await redis.incr(key);
      if (count === 1) await redis.expire(key, windowSec);
      if (count > max) {
        res.setHeader('Retry-After', String(windowSec));
        res.status(429).json({ error: 'Too many requests. Please try again later.' });
        return;
      }
      next();
    } catch (err) {
      logger.warn({ err }, 'rate limiter error; allowing request');
      next();
    }
  };
}

// Health/monitoring paths that must never be throttled (uptime pingers hit them often).
const HEALTH_PATHS = new Set(['/health', '/api/health', '/metrics', '/readyz', '/livez']);

/**
 * Global per-IP baseline limiter — a DDoS/abuse backstop applied across ALL routes,
 * on top of the tighter per-route limiters. Keyed by the real client IP (`trust proxy`
 * is set, so `req.ip` is the X-Forwarded-For client, not the load balancer). Skips
 * health/metrics so monitors aren't blocked; fails OPEN on Redis errors.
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
        res.setHeader('Retry-After', String(windowSec));
        res.status(429).json({ error: 'Too many requests. Please slow down.' });
        return;
      }
      next();
    } catch (err) {
      logger.warn({ err }, 'global rate limiter error; allowing request');
      next();
    }
  };
}
