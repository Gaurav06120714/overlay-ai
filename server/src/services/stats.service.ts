import { ConnectionService } from './connection.service';
import { LeetCodeService } from './platforms/leetcode';
import { CodeforcesService } from './platforms/codeforces';
import { CodeChefService } from './platforms/codechef.service';
import { HackerRankService } from './platforms/hackerrank.service';
import { redis } from '../lib/redis';
import { PlatformType } from '@prisma/client';
import prisma from '../lib/prisma';
import logger from '../lib/logger';
import { resilient } from '../lib/circuit-breaker';

// ── Cache TTLs ────────────────────────────────────────────────────────────────
// Aggregating 4 platforms simultaneously (LeetCode GraphQL, Codeforces API,
// CodeChef HTML scrape, HackerRank REST) can trigger IP bans / rate limits if
// refreshed too aggressively. 20 minutes (1200 s) sits comfortably in the
// recommended 15–30 min window while still feeling reasonably fresh.
const STATS_TTL_MS  = 1200_000; // 20 min (in-memory)
const STATS_TTL_SEC = 1200;     // 20 min (Redis)
// Snapshot fallback: last-known-good per-platform stats kept far longer than the
// fresh cache. If a live upstream fetch fails (platform down / rate-limited), we
// serve this stale snapshot instead of showing the user empty stats.
const SNAPSHOT_TTL_SEC = 604800; // 7 days

// In-memory L1 cache — survives within a single process restart cycle only.
// Avoids a Redis round-trip for the most common "same user, same minute" case.
const memoryCache = new Map<string, { data: any; expires: number }>();

/** Fetch per-platform stats, checking the individual Redis cache first. */
async function fetchPlatformStats(
  platform: PlatformType,
  username: string,
  userId: string,
): Promise<any> {
  const platformKey = `stats:platform:${userId}:${platform}`;
  const snapshotKey = `stats:snapshot:${userId}:${platform}`;

  // L2 — individual platform Redis cache
  try {
    const cached = await redis.get(platformKey);
    if (cached) {
      logger.debug(`[StatsService] Platform cache HIT: ${platform}:${username}`);
      return JSON.parse(cached);
    }
  } catch {
    // Redis unavailable — fall through to live fetch
  }

  // Fetch through a per-platform circuit breaker + retry-with-jitter. When a
  // platform is down/rate-limiting, the breaker trips and fails fast, and we
  // degrade to the last-known-good snapshot below instead of hammering it.
  const fetchLive = (): Promise<any> => {
    if (platform === PlatformType.leetcode) return LeetCodeService.getStats(username);
    if (platform === PlatformType.codeforces) return CodeforcesService.getStats(username);
    if (platform === PlatformType.codechef) return CodeChefService.getStats(username);
    if (platform === PlatformType.hackerrank) return HackerRankService.getStats(username);
    return Promise.resolve(null);
  };

  let stats: any = null;
  try {
    stats = await resilient(
      `platform:${platform}`,
      async () => {
        const s = await fetchLive();
        // Platform services swallow errors and return null; treat that as a
        // failure so the breaker/retry can react (and we fall back to a snapshot).
        if (!s) throw new Error(`${platform} returned no data`);
        return s;
      },
      { breaker: { failureThreshold: 5, cooldownMs: 30_000 }, retry: { retries: 2 } },
    );
  } catch {
    stats = null; // breaker open or retries exhausted → snapshot fallback below
  }

  if (stats) {
    // Write per-platform result to both the fresh cache and the long-lived
    // snapshot; a single failed platform won't bust the whole aggregate cache.
    try {
      await redis.setex(platformKey, STATS_TTL_SEC, JSON.stringify(stats));
      await redis.setex(snapshotKey, SNAPSHOT_TTL_SEC, JSON.stringify(stats));
    } catch {
      // Redis write failure is non-fatal
    }
    // Persist to Postgres too — the DB is the durable source of truth that
    // survives Redis eviction (Render's free Key Value tier) and process
    // restarts, so a user's stats never reset to empty across logins.
    try {
      await prisma.statsSnapshot.upsert({
        where: { userId_platform: { userId, platform } },
        create: { userId, platform, payload: stats },
        update: { payload: stats, fetchedAt: new Date() },
      });
    } catch (err) {
      logger.warn({ err }, `[StatsService] DB snapshot persist failed for ${platform}`);
    }
    return stats;
  }

  // Live fetch failed — degrade gracefully to the last-known-good snapshot
  // rather than surfacing empty stats to the user. Try the fast Redis snapshot
  // first, then fall back to the durable DB snapshot.
  try {
    const snapshot = await redis.get(snapshotKey);
    if (snapshot) {
      logger.warn(`[StatsService] Live fetch failed; serving Redis snapshot for ${platform}:${username}`);
      return JSON.parse(snapshot);
    }
  } catch {
    // Redis unavailable — fall through to the DB snapshot
  }

  try {
    const row = await prisma.statsSnapshot.findUnique({
      where: { userId_platform: { userId, platform } },
    });
    if (row?.payload) {
      logger.warn(`[StatsService] Serving durable DB snapshot for ${platform}:${username}`);
      return row.payload;
    }
  } catch (err) {
    logger.warn({ err }, `[StatsService] DB snapshot read failed for ${platform}`);
  }

  return null;
}

export class StatsService {
  static clearCache(userId: string) {
    memoryCache.delete(`stats:${userId}`);
  }

  /**
   * Aggregate over an explicit connection subset — used by the public profile,
   * which may exclude unverified platforms (docs/PLATFORM_OWNERSHIP_VERIFICATION.md).
   * Deliberately bypasses the shared `stats:${userId}` aggregate caches: the
   * dashboard (all connections) and the public view (verified-only) can
   * legitimately disagree. Per-platform caches/snapshots are still reused.
   */
  static async getAggregatedStatsForConnections(
    userId: string,
    connections: Array<{ platform: PlatformType; username: string }>,
  ) {
    const aggregated = {
      totalSolved: 0,
      totalContests: 0,
      platforms: {} as Record<string, any>,
    };

    await Promise.all(
      connections.map(async (conn) => {
        const stats = await fetchPlatformStats(conn.platform, conn.username, userId);
        if (stats) {
          aggregated.platforms[conn.platform] = { ...stats, username: conn.username };
        }
      }),
    );

    for (const p of Object.values(aggregated.platforms)) {
      aggregated.totalSolved += (p as any).total || 0;
      aggregated.totalContests += (p as any).contests || 0;
    }

    return aggregated;
  }

  static async getAggregatedStats(userId: string, force = false) {
    const startTime = Date.now();
    const cacheKey = `stats:${userId}`;

    if (!force) {
      // L1 — in-memory cache (fastest path, within a single process lifetime)
      const mem = memoryCache.get(cacheKey);
      if (mem && mem.expires > Date.now()) {
        logger.debug(`[StatsService] Memory cache HIT for ${userId} (${Date.now() - startTime}ms)`);
        return mem.data;
      }

      // L2 — aggregate Redis cache (shared across process restarts / replicas)
      try {
        const cached = await redis.get(cacheKey);
        if (cached) {
          const data = JSON.parse(cached);
          // Repopulate L1 so the next request within this process is instant
          memoryCache.set(cacheKey, { data, expires: Date.now() + STATS_TTL_MS });
          logger.debug(`[StatsService] Redis aggregate cache HIT for ${userId}`);
          return data;
        }
      } catch (err) {
        logger.warn('[StatsService] Redis aggregate cache read failed — proceeding with live fetch');
      }
    } else {
      // Force refresh — clear stale caches so per-platform fetches also skip Redis
      logger.info(`[StatsService] Force refresh requested for ${userId}`);
      memoryCache.delete(cacheKey);
      try { await redis.del(cacheKey); } catch { /* non-fatal */ }
      // Also clear per-platform caches
      const connections = await ConnectionService.listConnections(userId);
      for (const conn of connections) {
        try { await redis.del(`stats:platform:${userId}:${conn.platform}`); } catch { /* non-fatal */ }
      }
    }

    // L3 — live fetch from all connected platforms (concurrently, per-platform cached)
    const connections = await ConnectionService.listConnections(userId);
    const aggregated = await StatsService.getAggregatedStatsForConnections(userId, connections);

    // Write to L1 and L2 caches
    memoryCache.set(cacheKey, { data: aggregated, expires: Date.now() + STATS_TTL_MS });

    try {
      await redis.setex(cacheKey, STATS_TTL_SEC, JSON.stringify(aggregated));
    } catch (err) {
      logger.warn('[StatsService] Redis aggregate cache write failed');
    }

    logger.info(`[StatsService] Live fetch complete for ${userId} in ${Date.now() - startTime}ms`);
    return aggregated;
  }
}
