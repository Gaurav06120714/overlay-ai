/*
 * Submission judging worker logic (Phase 4) — extracted from the request path so
 * it runs on a BullMQ worker (spec #39: never block HTTP on code execution).
 *
 * IDEMPOTENT: a submission is claimed queued→running with an optimistic guard, so
 * a duplicate/retried job for an already-judged submission is a no-op and never
 * double-counts a score. Judging itself calls the external JudgeService, so no
 * user code runs in this process.
 */
import prisma from '../../lib/prisma';
import logger from '../../lib/logger';
import { JudgeService, type JudgeCase } from '../judge.service';
import { recomputeStanding } from './contest-standing';
import { emitContestStandings, emitContestSubmission, emitProblemSolved } from '../../realtime/io';

type TestCase = { input?: string; output?: string };

function toJudgeCases(sample: unknown, hidden: unknown): JudgeCase[] {
  const norm = (v: unknown): TestCase[] => (Array.isArray(v) ? (v as TestCase[]) : []);
  return [...norm(sample), ...norm(hidden)].map((t) => ({ input: t.input ?? '', expected: t.output ?? '' }));
}

const TERMINAL = new Set([
  'accepted', 'wrong_answer', 'time_limit_exceeded', 'memory_limit_exceeded',
  'runtime_error', 'compilation_error', 'system_error', 'cancelled',
]);

export interface ProcessResult {
  submissionId: string;
  status: string;
  skipped?: boolean;
}

export class SubmissionProcessor {
  /** Judge one submission. Safe to call more than once for the same id. */
  static async process(submissionId: string): Promise<ProcessResult> {
    // Claim: flip queued→running atomically. count===1 means we own this run.
    const claim = await prisma.submission.updateMany({
      where: { id: submissionId, status: 'queued' },
      data: { status: 'running' },
    });
    const sub = await prisma.submission.findUnique({
      where: { id: submissionId },
      select: {
        id: true, contestId: true, contestProblemId: true, userId: true,
        language: true, sourceCode: true, status: true,
      },
    });
    if (!sub) return { submissionId, status: 'not_found', skipped: true };

    // Already judged (and we didn't just claim it) → idempotent no-op.
    if (claim.count === 0 && TERMINAL.has(sub.status)) {
      return { submissionId, status: sub.status, skipped: true };
    }
    // (If status was 'running' from a crashed prior attempt, we re-judge below.)

    const problem = await prisma.contestProblem.findUnique({
      where: { id: sub.contestProblemId },
      select: { sampleTests: true, hiddenTests: true, points: true, scoringType: true, timeLimitMs: true, memoryLimitMb: true },
    });
    if (!problem) {
      await prisma.submission.update({
        where: { id: sub.id },
        data: { status: 'system_error', verdict: 'Problem no longer exists', judgedAt: new Date() },
      });
      return { submissionId, status: 'system_error' };
    }

    const cases = toJudgeCases(problem.sampleTests, problem.hiddenTests);
    const limits = { cpuTimeSec: (problem.timeLimitMs ?? 2000) / 1000, memoryKb: (problem.memoryLimitMb ?? 256) * 1024 };
    let status = 'accepted';
    let testsPassed = 0;
    const testsTotal = cases.length;
    let verdict: string | null = null;
    let execTimeMs: number | undefined;
    let memoryKb: number | undefined;
    try {
      if (testsTotal === 0) {
        status = 'system_error';
        verdict = 'No test cases configured for this problem';
      } else {
        const { cases: results } = await JudgeService.run(sub.language, sub.sourceCode, cases, limits);
        testsPassed = results.filter((r) => r.pass).length;
        execTimeMs = Math.max(0, ...results.map((r) => r.timeMs ?? 0)) || undefined;
        memoryKb = Math.max(0, ...results.map((r) => r.memoryKb ?? 0)) || undefined;
        if (testsPassed === testsTotal) {
          status = 'accepted';
        } else {
          // Use the first failing case's verdict (Judge0 gives TLE/MLE/RE/CE); else wrong_answer.
          const firstFail = results.find((r) => !r.pass);
          status = firstFail?.verdict ?? 'wrong_answer';
          verdict = firstFail?.verdict
            ? `${firstFail.verdict.replace(/_/g, ' ')} on test ${results.indexOf(firstFail) + 1}`
            : `${testsPassed}/${testsTotal} tests passed`;
        }
      }
    } catch (err) {
      status = 'system_error';
      verdict = err instanceof Error ? err.message : 'Judge unavailable';
    }

    const score =
      status === 'accepted'
        ? problem.points
        : problem.scoringType === 'partial' && testsTotal > 0
          ? Math.floor((problem.points * testsPassed) / testsTotal)
          : 0;

    await prisma.submission.update({
      where: { id: sub.id },
      data: { status: status as never, verdict, testsPassed, testsTotal, score, execTimeMs, memoryKb, judgedAt: new Date() },
    });

    // Recompute standing + broadcast (best-effort; DB row stays authoritative).
    try {
      await recomputeStanding(sub.userId, sub.contestId);
      emitContestStandings(sub.contestId);
      emitContestSubmission(sub.contestId, { userId: sub.userId, contestProblemId: sub.contestProblemId, status, accepted: status === 'accepted' });
      if (status === 'accepted') {
        const priorAccepted = await prisma.submission.count({
          where: { contestId: sub.contestId, userId: sub.userId, contestProblemId: sub.contestProblemId, status: 'accepted', id: { not: sub.id } },
        });
        if (priorAccepted === 0) emitProblemSolved(sub.contestId, { userId: sub.userId, contestProblemId: sub.contestProblemId });
      }
    } catch (err) {
      logger.warn({ err, submissionId }, 'post-judge standing/broadcast failed');
    }

    return { submissionId, status };
  }
}
