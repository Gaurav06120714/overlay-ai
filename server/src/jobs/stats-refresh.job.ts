import prisma from '../lib/prisma';
import logger from '../lib/logger';
import { env } from '../config/env';
import { StatsService } from '../services/stats.service';

/**
 * Dedicated stats-refresh cron.
 *
 * The git-service scheduler only drives code auto-sync; nothing proactively
 * refreshes the aggregated public stats. Without this, a user who hasn't loaded
 * the app in >20 min pays a cold 4-platform fetch (LeetCode GraphQL + Codeforces
 * + CodeChef scrape + HackerRank) on their next request.
 *
 * This job force-refreshes `getAggregatedStats` for recently-active users so the
 * Redis/DB snapshots stay warm and login feels instant. It is deliberately
 * bounded to avoid IP bans / rate limits on the upstream platforms:
 *   • only users seen in the last STATS_REFRESH_ACTIVE_DAYS days,
 *   • at most STATS_REFRESH_BATCH users per run (oldest snapshot first),
 *   • STATS_REFRESH_STAGGER_MS between users.
 */

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Users to refresh: active recently, with >=1 platform connection, staleness-first. */
async function selectUsers(): Promise<string[]> {
  const activeSince = new Date(Date.now() - env.STATS_REFRESH_ACTIVE_DAYS * 24 * 60 * 60 * 1000);

  const users = await prisma.user.findMany({
    where: {
      deletedAt: null,
      lastSeenAt: { gte: activeSince },
      connections: { some: {} }, // at least one connected platform
    },
    // Refresh the users whose snapshots are stalest first (nulls = never fetched).
    orderBy: { lastSeenAt: 'desc' },
    take: env.STATS_REFRESH_BATCH,
    select: { id: true },
  });

  return users.map((u) => u.id);
}

export async function runStatsRefreshJob(): Promise<{ refreshed: number; failed: number }> {
  const start = Date.now();
  let refreshed = 0;
  let failed = 0;

  const userIds = await selectUsers();
  if (userIds.length === 0) {
    logger.info('[StatsRefreshJob] No active connected users to refresh');
    return { refreshed, failed };
  }

  logger.info(`[StatsRefreshJob] Refreshing stats for ${userIds.length} active user(s)`);

  for (const userId of userIds) {
    try {
      await StatsService.getAggregatedStats(userId, true); // force = skip caches, re-fetch live
      refreshed++;
    } catch (err) {
      failed++;
      logger.warn({ err, userId }, '[StatsRefreshJob] Refresh failed for user');
    }
    if (env.STATS_REFRESH_STAGGER_MS > 0) await sleep(env.STATS_REFRESH_STAGGER_MS);
  }

  logger.info(
    `[StatsRefreshJob] Done: ${refreshed} refreshed, ${failed} failed in ${Date.now() - start}ms`,
  );
  return { refreshed, failed };
}
