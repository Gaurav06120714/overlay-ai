/*
 * Flash Arena matchmaking (Phase 6).
 *
 * A Redis pool of waiting players; a periodic tick() pairs them within a rating
 * band that widens the longer they wait, creates a 1v1 arena, and notifies both.
 * The backend owns pairing end-to-end — the client never picks its opponent
 * (spec #20). Pairing itself is a pure, tested function.
 */
import prisma from '../../lib/prisma';
import { redis } from '../../lib/redis';
import logger from '../../lib/logger';
import { ArenaMatchService } from './arena-match.service';
import { emitToUser } from '../../realtime/io';

const POOL_KEY = 'mm:pool';

export interface PoolEntry {
  userId: string;
  rating: number;
  joinedAt: number; // epoch ms
  platform: string;
}
export interface MatchConfig {
  baseBand: number; // acceptable rating gap at t=0
  growthPerSec: number; // band widening per second waited
  maxBand: number;
}
export const DEFAULT_CONFIG: MatchConfig = { baseBand: 100, growthPerSec: 25, maxBand: 1000 };

/** A waiting player's current acceptable rating gap. */
export function bandFor(waitMs: number, cfg: MatchConfig = DEFAULT_CONFIG): number {
  return Math.min(cfg.maxBand, cfg.baseBand + Math.max(0, waitMs / 1000) * cfg.growthPerSec);
}

/**
 * Pure pairing: sort by rating and greedily pair each unused player with the
 * nearest remaining one, if the rating gap fits the more-patient player's band.
 * Returns the matched pairs; unmatched players wait for a later (wider) tick.
 */
export function findMatches(pool: PoolEntry[], now: number, cfg: MatchConfig = DEFAULT_CONFIG): Array<[PoolEntry, PoolEntry]> {
  const sorted = [...pool].sort((a, b) => a.rating - b.rating || a.joinedAt - b.joinedAt);
  const used = new Set<string>();
  const pairs: Array<[PoolEntry, PoolEntry]> = [];
  for (let i = 0; i < sorted.length; i++) {
    const a = sorted[i];
    if (used.has(a.userId)) continue;
    // nearest not-yet-used neighbour to the right (larger or equal rating)
    let j = i + 1;
    while (j < sorted.length && used.has(sorted[j].userId)) j++;
    if (j >= sorted.length) continue;
    const b = sorted[j];
    if (a.platform !== b.platform) continue; // don't cross platforms
    const gap = b.rating - a.rating;
    const band = Math.max(bandFor(now - a.joinedAt, cfg), bandFor(now - b.joinedAt, cfg));
    if (gap <= band) {
      pairs.push([a, b]);
      used.add(a.userId);
      used.add(b.userId);
    }
  }
  return pairs;
}

export class MatchmakingService {
  /** Enter the queue (idempotent — re-joining refreshes prefs, keeps waited time). */
  static async join(userId: string, prefs: { platform?: string } = {}): Promise<{ queued: boolean }> {
    const existing = await redis.hget(POOL_KEY, userId).catch(() => null);
    const joinedAt = existing ? (JSON.parse(existing) as PoolEntry).joinedAt : Date.now();
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { rating: true } });
    const entry: PoolEntry = { userId, rating: user?.rating ?? 1500, joinedAt, platform: prefs.platform ?? 'cv' };
    await redis.hset(POOL_KEY, userId, JSON.stringify(entry));
    return { queued: true };
  }

  static async leave(userId: string): Promise<{ left: boolean }> {
    await redis.hdel(POOL_KEY, userId).catch(() => {});
    return { left: true };
  }

  static async status(userId: string): Promise<{ inQueue: boolean; waitedMs?: number }> {
    const v = await redis.hget(POOL_KEY, userId).catch(() => null);
    if (!v) return { inQueue: false };
    return { inQueue: true, waitedMs: Date.now() - (JSON.parse(v) as PoolEntry).joinedAt };
  }

  /** Pair waiting players, create arenas, and notify both. Returns matches made. */
  static async tick(now: number = Date.now()): Promise<number> {
    let pool: PoolEntry[];
    try {
      const raw = await redis.hgetall(POOL_KEY);
      pool = Object.values(raw).map((v) => JSON.parse(v) as PoolEntry);
    } catch (err) {
      logger.warn({ err }, '[Matchmaking] pool read failed');
      return 0;
    }
    if (pool.length < 2) return 0;

    const pairs = findMatches(pool, now);
    let made = 0;
    for (const [a, b] of pairs) {
      try {
        // Claim both atomically-ish: remove from pool before creating the arena.
        const removed = await redis.hdel(POOL_KEY, a.userId, b.userId);
        if (removed < 2) continue; // one of them already left/matched
        const arena = await ArenaMatchService.createMatch({ userId: a.userId, platform: a.platform }, { userId: b.userId });
        emitToUser(a.userId, 'arena:matched', { arenaId: arena.id, opponentId: b.userId });
        emitToUser(b.userId, 'arena:matched', { arenaId: arena.id, opponentId: a.userId });
        made++;
      } catch (err) {
        logger.warn({ err, a: a.userId, b: b.userId }, '[Matchmaking] failed to create match');
      }
    }
    if (made) logger.info({ made }, '[Matchmaking] matches created');
    return made;
  }

  /** Finish 1v1 arenas whose time is up (draw or winner-by-score). Idempotent. */
  static async finalizeExpired(now: number = Date.now()): Promise<number> {
    const arenas = await prisma.arena.findMany({
      where: { status: 'live', name: '1v1 Flash Arena', startedAt: { not: null } },
      select: { id: true, startedAt: true, durationMin: true },
    });
    let n = 0;
    for (const a of arenas) {
      if (now >= a.startedAt!.getTime() + a.durationMin * 60000) {
        try {
          const r = await ArenaMatchService.finalizeMatch(a.id);
          if (r.finalized && !r.already) n++;
        } catch (err) {
          logger.warn({ err, arenaId: a.id }, '[Matchmaking] expired-match finalize failed');
        }
      }
    }
    return n;
  }
}
