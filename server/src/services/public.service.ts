import prisma from '../lib/prisma';
import { StatsService } from './stats.service';
import { FollowService } from './follow.service';
import logger from '../lib/logger';
import { redis } from '../lib/redis';
import { filterConnectionsForPublic } from '../utils/publicVisibility';

export class PublicService {
  static async getPublicProfile(handle: string, viewerId?: string) {
    const cacheKey = `public:${handle}`;

    // The cached part is viewer-independent. Follow stats (counts + isFollowing)
    // are appended fresh on every request: counts change often and isFollowing
    // is per-viewer, so neither may live inside the shared cache entry.
    let profile: any | null = null;

    try {
      const cached = await redis.get(cacheKey);
      if (cached) profile = JSON.parse(cached);
    } catch (err) {
      logger.warn('Redis cache read failed for public profile');
    }

    let userId: string | undefined = profile?.user?.id;

    if (!profile || !userId) {
      const user = await prisma.user.findUnique({
        where: { handle },
        select: {
          id: true,
          handle: true,
          displayName: true,
          avatarUrl: true,
          selectedBadge: true,
          publicProfileEnabled: true,
        }
      });

      if (!user) {
        throw new Error('User not found');
      }

      if (!user.publicProfileEnabled) {
        throw new Error('This profile is private');
      }

      // Verification badges (docs/PLATFORM_OWNERSHIP_VERIFICATION.md) — public
      // viewers get the proof, not just the raw handle.
      const connections = await prisma.connection.findMany({
        where: { userId: user.id, deletedAt: null },
        select: { platform: true, username: true, verified: true, verifiedAt: true },
      });

      // Phase 4 enforcement: unverified platforms are withheld from every
      // public aggregation (stats, difficulty/heatmap, topics, platform list)
      // unless the legacy guard in filterConnectionsForPublic applies — then
      // everything stays visible but the payload flags `unverified` so the
      // frontend can show a "pending verification" notice.
      const visibility = filterConnectionsForPublic(connections);
      const stats = await StatsService.getAggregatedStatsForConnections(user.id, visibility.included);

      // Topic strengths — aggregated from real captured submissions
      // (Problem.topics, populated by extension ingest), not decorative.
      // Scoped to publicly-visible connections for the same reason as stats.
      const problems = await prisma.problem.findMany({
        where: {
          userId: user.id,
          platform: { in: visibility.included.map((c) => c.platform) },
        },
        select: { topics: true },
      });
      const topicCounts: Record<string, number> = {};
      for (const p of problems) for (const t of p.topics) topicCounts[t] = (topicCounts[t] || 0) + 1;
      const topicStrengths = Object.entries(topicCounts)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 12);

      userId = user.id;
      profile = {
        user: {
          id: user.id,
          handle: user.handle,
          displayName: user.displayName,
          avatarUrl: user.avatarUrl,
          selectedBadge: user.selectedBadge,
        },
        stats,
        platforms: visibility.included,
        topicStrengths,
        unverified: visibility.unverified,
      };

      try {
        await redis.setex(cacheKey, 900, JSON.stringify(profile)); // Cache for 15 mins
      } catch (err) {
        logger.warn('Redis cache write failed for public profile');
      }
    }

    const social = await FollowService.getFollowStats(userId!, viewerId);

    return {
      ...profile,
      social: { ...social, isSelf: viewerId === userId },
    };
  }
}
