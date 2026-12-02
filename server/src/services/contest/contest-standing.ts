/*
 * Standing recomputation (Phase 2/4) — extracted so both the request path
 * (official-contest.service) and the judge worker (submission-processor) can
 * recompute a participant's row without importing each other (breaks a cycle,
 * keeps the domain single-responsibility per spec #47).
 *
 * Recomputes ONE participant from their judged submissions, upserts the durable
 * ContestStanding row, and mirrors it into the Redis live board.
 */
import prisma from '../../lib/prisma';
import {
  computeParticipantStanding,
  type ScoringConfig,
  type ScoringMode,
  type ScoringProblem,
  type ScoringSubmission,
} from './scoring.service';
import { ContestLeaderboardService } from './contest-leaderboard.service';

export async function recomputeStanding(userId: string, contestId: string) {
  const contest = await prisma.contest.findUnique({
    where: { id: contestId },
    select: { scoring: true, penaltyMinutes: true, startedAt: true, scheduledStartAt: true },
  });
  if (!contest) return;

  // Disqualified participants never appear on the board — drop any stale row.
  const reg = await prisma.contestRegistration.findUnique({
    where: { contestId_userId: { contestId, userId } },
    select: { status: true },
  });
  if (reg?.status === 'disqualified') {
    await prisma.contestStanding.deleteMany({ where: { contestId, userId } });
    await ContestLeaderboardService.removeParticipant(contestId, userId);
    return;
  }

  const problems = await prisma.contestProblem.findMany({
    where: { contestId },
    select: { id: true, points: true, scoringType: true },
  });
  const subs = await prisma.submission.findMany({
    where: { contestId, userId, duringContest: true },
    select: { contestProblemId: true, status: true, testsPassed: true, testsTotal: true, createdAt: true },
    orderBy: { createdAt: 'asc' },
  });

  const cfg: ScoringConfig = {
    mode: contest.scoring as ScoringMode,
    penaltyMinutes: contest.penaltyMinutes,
    startAt: contest.startedAt ?? contest.scheduledStartAt ?? new Date(0),
  };
  const scoringProblems: ScoringProblem[] = problems.map((p) => ({
    id: p.id,
    points: p.points,
    scoringType: p.scoringType as ScoringProblem['scoringType'],
  }));
  const scoringSubs: ScoringSubmission[] = subs.map((s) => ({
    contestProblemId: s.contestProblemId,
    accepted: s.status === 'accepted',
    testsPassed: s.testsPassed,
    testsTotal: s.testsTotal,
    penalized: s.status !== 'system_error' && s.status !== 'compilation_error',
    createdAt: s.createdAt,
  }));

  const standing = computeParticipantStanding(cfg, scoringProblems, scoringSubs);
  await prisma.contestStanding.upsert({
    where: { contestId_userId: { contestId, userId } },
    create: {
      contestId,
      userId,
      score: standing.score,
      penalty: standing.penalty,
      solvedCount: standing.solvedCount,
      lastAcceptedAt: standing.lastAcceptedAt,
      perProblem: standing.perProblem as object,
    },
    update: {
      score: standing.score,
      penalty: standing.penalty,
      solvedCount: standing.solvedCount,
      lastAcceptedAt: standing.lastAcceptedAt,
      perProblem: standing.perProblem as object,
    },
  });
  // Mirror into the Redis live board (best-effort; the DB row is authoritative).
  await ContestLeaderboardService.update(contestId, userId, standing);
  return standing;
}
