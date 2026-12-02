/*
 * Admin contest analytics (Phase 10).
 *
 * Aggregates the data the earlier phases already persist — submissions,
 * registrations, results, hint logs, anti-cheat signals — into the dashboard
 * numbers (spec #37). Owner- or admin-gated at the controller.
 */
import prisma from '../../lib/prisma';
import { AntiCheatService } from '../anticheat.service';

export class ContestAnalyticsService {
  static async getAnalytics(contestId: string) {
    const contest = await prisma.contest.findUnique({
      where: { id: contestId },
      select: { id: true, name: true, status: true, kind: true, startedAt: true, scheduledStartAt: true },
    });
    if (!contest || contest.kind !== 'official') throw new Error('Contest not found');
    const start = contest.startedAt ?? contest.scheduledStartAt ?? null;

    const [registrations, submissions, results, problems, hintTotal, hintByLevel, suspicion] = await Promise.all([
      prisma.contestRegistration.count({ where: { contestId } }),
      prisma.submission.findMany({
        where: { contestId, duringContest: true },
        select: { userId: true, contestProblemId: true, language: true, status: true, createdAt: true },
      }),
      prisma.contestResult.findMany({ where: { contestId }, select: { score: true, ratingChange: true, rank: true } }),
      prisma.contestProblem.findMany({ where: { contestId }, select: { id: true, title: true, order: true } }),
      prisma.aiHintLog.count({ where: { contestId } }),
      prisma.aiHintLog.groupBy({ by: ['level'], where: { contestId }, _count: { _all: true } }),
      AntiCheatService.getContestSuspicion(contestId),
    ]);

    // Participants who actually submitted.
    const participants = new Set(submissions.map((s) => s.userId));
    const solvers = new Set(submissions.filter((s) => s.status === 'accepted').map((s) => s.userId));

    // Distributions.
    const verdicts: Record<string, number> = {};
    const languages: Record<string, number> = {};
    for (const s of submissions) {
      verdicts[s.status] = (verdicts[s.status] ?? 0) + 1;
      languages[s.language] = (languages[s.language] ?? 0) + 1;
    }

    // Per-problem: attempted vs solved (distinct users), avg attempts, avg first-solve time.
    const perProblem = problems
      .sort((a, b) => a.order - b.order)
      .map((p) => {
        const subs = submissions.filter((s) => s.contestProblemId === p.id);
        const attemptedUsers = new Set(subs.map((s) => s.userId));
        const byUser = new Map<string, typeof subs>();
        for (const s of subs) {
          if (!byUser.has(s.userId)) byUser.set(s.userId, []);
          byUser.get(s.userId)!.push(s);
        }
        let solvedUsers = 0;
        let attemptsToSolveTotal = 0;
        let solveTimeTotal = 0;
        let solveTimeCount = 0;
        for (const list of byUser.values()) {
          const ordered = list.slice().sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
          const acIndex = ordered.findIndex((s) => s.status === 'accepted');
          if (acIndex >= 0) {
            solvedUsers += 1;
            attemptsToSolveTotal += acIndex + 1;
            if (start) {
              solveTimeTotal += Math.max(0, (ordered[acIndex].createdAt.getTime() - start.getTime()) / 1000);
              solveTimeCount += 1;
            }
          }
        }
        return {
          problemId: p.id,
          title: p.title,
          attempted: attemptedUsers.size,
          solved: solvedUsers,
          solveRate: attemptedUsers.size ? round2(solvedUsers / attemptedUsers.size) : 0,
          avgAttemptsToSolve: solvedUsers ? round2(attemptsToSolveTotal / solvedUsers) : 0,
          avgSolveTimeSec: solveTimeCount ? Math.round(solveTimeTotal / solveTimeCount) : null,
        };
      });

    const scores = results.map((r) => r.score);
    const ratingChanges = results.map((r) => r.ratingChange).filter((c): c is number => c != null);

    return {
      contest: { id: contest.id, name: contest.name, status: contest.status },
      participation: {
        registrations,
        participants: participants.size,
        solvers: solvers.size,
        completionRate: registrations ? round2(solvers.size / registrations) : 0,
      },
      submissions: {
        total: submissions.length,
        verdictDistribution: verdicts,
        languageDistribution: languages,
      },
      perProblem,
      scoring: {
        avgScore: scores.length ? round2(avg(scores)) : 0,
        maxScore: scores.length ? Math.max(...scores) : 0,
        avgRatingChange: ratingChanges.length ? round2(avg(ratingChanges)) : 0,
      },
      aiHints: { total: hintTotal, byLevel: Object.fromEntries(hintByLevel.map((h) => [h.level, h._count._all])) },
      antiCheat: {
        flagged: suspicion.filter((r) => r.tier !== 'NORMAL').length,
        byTier: countBy(suspicion.map((r) => r.tier)),
      },
    };
  }
}

const avg = (xs: number[]): number => xs.reduce((a, b) => a + b, 0) / xs.length;
const round2 = (n: number): number => Math.round(n * 100) / 100;
function countBy(xs: string[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const x of xs) out[x] = (out[x] ?? 0) + 1;
  return out;
}
