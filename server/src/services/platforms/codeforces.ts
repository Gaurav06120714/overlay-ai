import axios from 'axios';
import logger from '../../lib/logger';
import { redis } from '../../lib/redis';

export class CodeforcesService {
  static async getStats(username: string) {
    // Individual problem-tag cache (long-lived — CF tags don't change)
    const TAG_TTL_SEC = 86400 * 7; // 7 days

    try {
      // Run both requests concurrently — rating history is non-critical
      const [statusRes, ratingRes] = await Promise.all([
        axios.get(`https://codeforces.com/api/user.status?handle=${username}`, {
          timeout: 8000,
        }),
        axios
          .get(`https://codeforces.com/api/user.rating?handle=${username}`, {
            timeout: 8000,
          })
          .catch(() => null),
      ]);

      if (statusRes.data.status !== 'OK') return null;

      const submissions = statusRes.data.result as any[];
      const ratingHistory =
        ratingRes?.data?.status === 'OK' ? ratingRes.data.result : [];

      const solved = new Set<string>();
      const heatmap: Record<string, number> = {};
      const languages: Record<string, number> = {};
      const topics: Record<string, number> = {};
      const recent: any[] = [];

      for (const sub of submissions) {
        if (sub.verdict !== 'OK') continue;
        const probId = `${sub.problem.contestId}-${sub.problem.index}`;

        if (!solved.has(probId)) {
          solved.add(probId);

          const lang = sub.programmingLanguage as string;
          languages[lang] = (languages[lang] || 0) + 1;

          const tags: string[] = sub.problem.tags || [];
          for (const tag of tags) {
            topics[tag] = (topics[tag] || 0) + 1;
          }

          // Try to enrich tags from Redis tag cache (populated by prior requests)
          if (recent.length < 15) {
            const tagCacheKey = `tag_cache:codeforces:${probId}`;
            let cachedTags: string[] | null = null;
            try {
              const raw = await redis.get(tagCacheKey);
              cachedTags = raw ? (JSON.parse(raw) as string[]) : null;
            } catch { /* ignore */ }

            // Store the CF-provided tags in the cache if not already present
            if (!cachedTags && tags.length > 0) {
              try {
                await redis.setex(tagCacheKey, TAG_TTL_SEC, JSON.stringify(tags));
              } catch { /* ignore */ }
            }

            recent.push({
              title: `${sub.problem.contestId}${sub.problem.index} - ${sub.problem.name}`,
              titleSlug: probId,
              timestamp: sub.creationTimeSeconds as number,
              rating: sub.problem.rating,
              tags: cachedTags || tags,
            });
          }
        }

        const ts = sub.creationTimeSeconds as number;
        heatmap[ts.toString()] = (heatmap[ts.toString()] || 0) + 1;
      }

      // Contests participated = number of rated contests in the rating history.
      const contests = ratingHistory.length;
      // Current rating = the newRating of the most recent rated contest.
      const rating = contests > 0 ? ratingHistory[contests - 1].newRating : 0;
      // Acceptance rate = accepted submissions / all submissions.
      const acceptedSubs = submissions.filter((s) => s.verdict === 'OK').length;
      const accuracy = submissions.length > 0
        ? Math.round((acceptedSubs / submissions.length) * 100)
        : 0;

      return {
        total: solved.size,
        contests,
        rating,
        accuracy,
        heatmap,
        languages,
        topics,
        recent,
        ratingHistory,
      };
    } catch (error) {
      logger.error({ username }, 'Failed to fetch Codeforces stats');
      return null;
    }
  }
}
