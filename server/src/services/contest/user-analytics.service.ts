/*
 * User performance analytics (Phase 10) — the profile numbers (spec #38):
 * rating, contest record (win rate, avg rank/score), problems solved, strongest
 * / weakest topics, recent contests, and the rating graph. No private data.
 */
import prisma from '../../lib/prisma';

export class UserAnalyticsService {
  static async getPerformance(userId: string) {
    const [user, results, recent, problems, ratingHistory] = await Promise.all([
      prisma.user.findUnique({ where: { id: userId }, select: { rating: true, maxRating: true, contestsPlayed: true } }),
      prisma.contestResult.findMany({ where: { userId }, select: { rank: true, score: true, ratingChange: true } }),
      prisma.contestResult.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 5,
        select: { rank: true, score: true, ratingChange: true, createdAt: true, contest: { select: { id: true, name: true } } },
      }),
      prisma.problem.findMany({ where: { userId }, select: { topics: true } }),
      prisma.ratingHistory.findMany({ where: { userId }, orderBy: { createdAt: 'asc' }, select: { oldRating: true, newRating: true, change: true, createdAt: true } }),
    ]);
    if (!user) throw new Error('User not found');

    const ranks = results.map((r) => r.rank);
    const scores = results.map((r) => r.score);
    const wins = results.filter((r) => r.rank === 1).length;

    // Topic strengths (most solved) and weaknesses (least solved among those seen).
    const topicCounts: Record<string, number> = {};
    for (const p of problems) for (const t of p.topics) topicCounts[t] = (topicCounts[t] ?? 0) + 1;
    const sortedTopics = Object.entries(topicCounts).sort((a, b) => b[1] - a[1]);

    return {
      rating: { current: user.rating, max: user.maxRating, contestsPlayed: user.contestsPlayed },
      record: {
        contests: results.length,
        wins,
        winRate: results.length ? round2(wins / results.length) : 0,
        avgRank: ranks.length ? round2(avg(ranks)) : null,
        bestRank: ranks.length ? Math.min(...ranks) : null,
        avgScore: scores.length ? round2(avg(scores)) : 0,
      },
      problemsSolved: problems.length,
      strongestTopics: sortedTopics.slice(0, 5).map(([topic, count]) => ({ topic, count })),
      weakestTopics: sortedTopics.slice(-5).reverse().map(([topic, count]) => ({ topic, count })),
      recentContests: recent.map((r) => ({
        contest: r.contest,
        rank: r.rank,
        score: r.score,
        ratingChange: r.ratingChange,
        at: r.createdAt,
      })),
      ratingGraph: ratingHistory.map((h) => ({ rating: h.newRating, change: h.change, at: h.createdAt })),
    };
  }
}

const avg = (xs: number[]): number => xs.reduce((a, b) => a + b, 0) / xs.length;
const round2 = (n: number): number => Math.round(n * 100) / 100;
