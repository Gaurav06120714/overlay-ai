/*
 * Official-contest persistence + judging (Phase 2).
 *
 * The stateful counterpart to the pure scoring/lifecycle modules: it validates
 * every action against the SERVER clock + contest config, persists submissions,
 * runs them through the existing JudgeService, and recomputes standings inside
 * a transaction so concurrent submissions can't corrupt a participant's row.
 *
 * Informal (join-code) contests are untouched — this path only serves
 * Contest.kind === 'official'.
 */
import prisma from '../../lib/prisma';
import logger from '../../lib/logger';
import type { ScoringMode } from './scoring.service';
import {
  canRegister,
  canSubmit,
  type ContestSchedule,
} from './lifecycle';
import { ContestLeaderboardService } from './contest-leaderboard.service';
import { enqueueJudge } from '../../jobs/contest-queue';
import { SubmissionProcessor } from './submission-processor';

const CREATOR_ROLES = new Set(['contest_creator', 'admin', 'super_admin']);
const MAX_SOURCE_BYTES = 64 * 1024; // 64 KB submission cap

/** Map a Contest row to the pure-lifecycle schedule shape. */
function toSchedule(c: {
  status: string;
  registrationStartsAt: Date | null;
  registrationEndsAt: Date | null;
  scheduledStartAt: Date | null;
  scheduledEndAt: Date | null;
  startedAt: Date | null;
  endedAt: Date | null;
  durationMin: number;
}): ContestSchedule {
  return {
    status: c.status as ContestSchedule['status'],
    registrationStartsAt: c.registrationStartsAt,
    registrationEndsAt: c.registrationEndsAt,
    scheduledStartAt: c.scheduledStartAt,
    scheduledEndAt: c.scheduledEndAt,
    startedAt: c.startedAt,
    endedAt: c.endedAt,
    durationMin: c.durationMin,
  };
}

type TestCase = { input?: string; output?: string };

export class OfficialContestService {
  /** Create an official (scheduled/judged) contest. Requires an authoring role. */
  static async createOfficial(
    userId: string,
    input: {
      name: string;
      slug?: string;
      description?: string;
      scoring?: ScoringMode;
      penaltyMinutes?: number;
      durationMin?: number;
      registrationStartsAt?: Date;
      registrationEndsAt?: Date;
      scheduledStartAt?: Date;
      maxParticipants?: number;
      ratingEligible?: boolean;
      problems?: Array<{
        title: string;
        statementHtml?: string;
        difficulty?: string;
        points?: number;
        scoringType?: 'binary' | 'partial';
        timeLimitMs?: number;
        memoryLimitMb?: number;
        languages?: string[];
        sampleTests?: TestCase[];
        hiddenTests?: TestCase[];
      }>;
    },
  ) {
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { role: true } });
    if (!user || !CREATOR_ROLES.has(user.role)) {
      throw new Error('You do not have permission to create official contests');
    }
    const name = input.name?.trim();
    if (!name) throw new Error('Contest name is required');

    const joinCode = await uniqueJoinCode();
    return prisma.contest.create({
      data: {
        ownerId: userId,
        kind: 'official',
        name,
        slug: input.slug?.trim() || null,
        description: input.description ?? null,
        joinCode,
        status: 'draft',
        scoring: (input.scoring ?? 'acm'),
        penaltyMinutes: input.penaltyMinutes ?? 20,
        durationMin: input.durationMin ?? 120,
        registrationStartsAt: input.registrationStartsAt ?? null,
        registrationEndsAt: input.registrationEndsAt ?? null,
        scheduledStartAt: input.scheduledStartAt ?? null,
        maxParticipants: input.maxParticipants ?? null,
        ratingEligible: input.ratingEligible ?? false,
        problems: {
          create: (input.problems ?? []).map((p, i) => ({
            title: p.title,
            statementHtml: p.statementHtml ?? null,
            difficulty: p.difficulty ?? 'med',
            order: i,
            points: p.points ?? 100,
            scoringType: p.scoringType ?? 'binary',
            timeLimitMs: p.timeLimitMs ?? 2000,
            memoryLimitMb: p.memoryLimitMb ?? 256,
            languages: p.languages ?? [],
            sampleTests: (p.sampleTests ?? []) as object,
            hiddenTests: (p.hiddenTests ?? []) as object,
          })),
        },
      },
      select: { id: true, name: true, slug: true, joinCode: true, status: true, kind: true },
    });
  }

  /** Register the caller for an official contest (idempotent, capacity-checked). */
  static async register(userId: string, contestId: string) {
    const contest = await prisma.contest.findUnique({
      where: { id: contestId },
      select: contestScheduleSelect,
    });
    if (!contest || contest.kind !== 'official') throw new Error('Contest not found');
    if (!canRegister(toSchedule(contest), new Date())) {
      throw new Error('Registration is not open for this contest');
    }
    const existing = await prisma.contestRegistration.findUnique({
      where: { contestId_userId: { contestId, userId } },
      select: { id: true },
    });
    if (existing) return { registered: true, already: true };

    if (contest.maxParticipants != null) {
      const count = await prisma.contestRegistration.count({ where: { contestId, status: 'registered' } });
      if (count >= contest.maxParticipants) throw new Error('This contest is full');
    }
    await prisma.contestRegistration.create({ data: { contestId, userId } });
    return { registered: true, already: false };
  }

  /**
   * Submit a solution: validate window + registration, persist the submission,
   * judge it against sample + hidden tests, then recompute this participant's
   * standing — all so the client never sees hidden tests and can't fake a score.
   */
  static async submit(
    userId: string,
    contestId: string,
    contestProblemId: string,
    language: string,
    sourceCode: string,
  ) {
    if (!sourceCode?.trim()) throw new Error('Source code is required');
    if (Buffer.byteLength(sourceCode, 'utf8') > MAX_SOURCE_BYTES) throw new Error('Submission too large');

    const contest = await prisma.contest.findUnique({ where: { id: contestId }, select: contestScheduleSelect });
    if (!contest || contest.kind !== 'official') throw new Error('Contest not found');

    const registered = await prisma.contestRegistration.findUnique({
      where: { contestId_userId: { contestId, userId } },
      select: { id: true, status: true },
    });
    if (!registered) throw new Error('Register for the contest before submitting');
    if (registered.status === 'disqualified') throw new Error('You have been disqualified from this contest');
    if (!canSubmit(toSchedule(contest), new Date())) throw new Error('The contest is not accepting submissions right now');

    const problem = await prisma.contestProblem.findFirst({
      where: { id: contestProblemId, contestId },
      select: { id: true, sampleTests: true, hiddenTests: true, languages: true, points: true, scoringType: true },
    });
    if (!problem) throw new Error('Problem not found in this contest');
    if (problem.languages.length > 0 && !problem.languages.includes(language)) {
      throw new Error('That language is not allowed for this problem');
    }

    // Allocate a per-(contest,user) submission number, retrying on the rare race
    // (the @@unique([contestId,userId,submissionNumber]) is the backstop).
    const submission = await createNumberedSubmission({
      contestId,
      contestProblemId,
      userId,
      language,
      sourceCode,
    });

    // Judge off the request path (spec #39): enqueue for the worker. If the queue
    // is unavailable (Redis down), judge inline so the submission still resolves
    // (spec #40 graceful degradation). Hidden tests are never returned either way.
    try {
      await enqueueJudge({ submissionId: submission.id });
    } catch (err) {
      logger.warn({ err, submissionId: submission.id }, 'judge enqueue failed — processing inline');
      await SubmissionProcessor.process(submission.id);
    }

    return {
      submissionId: submission.id,
      submissionNumber: submission.submissionNumber,
      status: 'queued', // verdict arrives via the socket (submission:completed) or GET /my-submissions
    };
  }

  /** Ranked standings, served from the Redis live board (DB fallback). */
  static async standings(contestId: string) {
    const board = await ContestLeaderboardService.getBoard(contestId);
    return board.map((r) => ({
      rank: r.rank,
      user: r.user,
      score: r.score,
      penalty: r.penalty,
      solved: r.solved,
      perProblem: r.perProblem,
    }));
  }

  /** Contest problems with hidden tests stripped (safe for the client). */
  static async listProblems(userId: string, contestId: string) {
    const contest = await prisma.contest.findUnique({ where: { id: contestId }, select: { id: true, kind: true } });
    if (!contest || contest.kind !== 'official') throw new Error('Contest not found');
    const problems = await prisma.contestProblem.findMany({
      where: { contestId },
      orderBy: { order: 'asc' },
      select: {
        id: true, title: true, difficulty: true, statementHtml: true, inputFormat: true, outputFormat: true,
        constraints: true, timeLimitMs: true, memoryLimitMb: true, languages: true, points: true, order: true,
        sampleTests: true, // sample only — hiddenTests deliberately not selected
      },
    });
    return problems;
  }

  /** Final ranked results for a contest (rating change + coins), from ContestResult. */
  static async results(contestId: string) {
    return prisma.contestResult.findMany({
      where: { contestId },
      orderBy: { rank: 'asc' },
      select: {
        rank: true, score: true, penalty: true, solvedCount: true,
        oldRating: true, newRating: true, ratingChange: true, performanceRating: true, coinsEarned: true,
        user: { select: { handle: true, displayName: true, avatarUrl: true } },
      },
    });
  }

  /** The caller's contest-history: every finalized contest they placed in. */
  static async contestHistory(userId: string) {
    return prisma.contestResult.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      select: {
        rank: true, score: true, solvedCount: true,
        oldRating: true, newRating: true, ratingChange: true, performanceRating: true, coinsEarned: true, createdAt: true,
        contest: { select: { id: true, name: true, slug: true, scheduledStartAt: true } },
      },
    });
  }

  /** The caller's rating timeline (for the profile rating graph). */
  static async ratingHistory(userId: string) {
    const [rows, user] = await Promise.all([
      prisma.ratingHistory.findMany({
        where: { userId },
        orderBy: { createdAt: 'asc' },
        select: { oldRating: true, newRating: true, change: true, createdAt: true, contest: { select: { id: true, name: true } } },
      }),
      prisma.user.findUnique({ where: { id: userId }, select: { rating: true, maxRating: true, contestsPlayed: true } }),
    ]);
    return { current: user, history: rows };
  }

  /** The caller's own submissions for a contest. */
  static async mySubmissions(userId: string, contestId: string) {
    return prisma.submission.findMany({
      where: { contestId, userId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true, contestProblemId: true, language: true, status: true, verdict: true,
        testsPassed: true, testsTotal: true, score: true, submissionNumber: true, createdAt: true, judgedAt: true,
      },
    });
  }
}

const contestScheduleSelect = {
  id: true,
  kind: true,
  status: true,
  maxParticipants: true,
  registrationStartsAt: true,
  registrationEndsAt: true,
  scheduledStartAt: true,
  scheduledEndAt: true,
  startedAt: true,
  endedAt: true,
  durationMin: true,
} as const;

async function uniqueJoinCode(): Promise<string> {
  for (let i = 0; i < 12; i++) {
    const code = String(Math.floor(100000 + Math.random() * 900000));
    const exists = await prisma.contest.findUnique({ where: { joinCode: code }, select: { id: true } });
    if (!exists) return code;
  }
  throw new Error('Could not allocate a join code');
}

/** Insert a submission with a monotonic per-(contest,user) number, retrying on collision. */
async function createNumberedSubmission(data: {
  contestId: string;
  contestProblemId: string;
  userId: string;
  language: string;
  sourceCode: string;
}) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const count = await prisma.submission.count({ where: { contestId: data.contestId, userId: data.userId } });
    try {
      return await prisma.submission.create({
        data: { ...data, submissionNumber: count + 1, status: 'queued' },
        select: { id: true, submissionNumber: true },
      });
    } catch (err) {
      // Unique violation on (contestId,userId,submissionNumber) → someone else
      // took this number; recount and retry.
      if (isUniqueViolation(err) && attempt < 4) continue;
      throw err;
    }
  }
  throw new Error('Could not allocate a submission number');
}

function isUniqueViolation(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: string }).code === 'P2002';
}
