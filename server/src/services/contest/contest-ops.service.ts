/*
 * Contest lifecycle automation + finalization (Phase 4).
 *
 *   tick()     — periodic scan (node-cron): flips official contests upcoming/
 *                registration_open → live at start time, and live → ended at end
 *                time, emitting realtime events and enqueuing finalization.
 *   finalize() — authoritative final standings pass, then status → finalized.
 *
 * Every transition is GUARDED with a conditional updateMany so a duplicate tick
 * or a retried job can never double-apply. finalize() is idempotent (early-out on
 * already-finalized). Rating + rewards land here in Phase 5, gated on finalizedAt.
 */
import { Prisma } from '@prisma/client';
import prisma from '../../lib/prisma';
import logger from '../../lib/logger';
import { effectiveEnd, effectiveStart, type ContestSchedule } from './lifecycle';
import { recomputeStanding } from './contest-standing';
import { rankStandings } from './scoring.service';
import { RatingService } from './rating.service';
import { computeCoinRewards } from './reward.service';
import { emitContestLifecycle } from '../../realtime/io';
import { enqueueFinalize } from '../../jobs/contest-queue';

const scheduleSelect = {
  id: true,
  status: true,
  registrationStartsAt: true,
  registrationEndsAt: true,
  scheduledStartAt: true,
  scheduledEndAt: true,
  startedAt: true,
  endedAt: true,
  durationMin: true,
} as const;

type ScheduleRow = {
  id: string;
  status: string;
  registrationStartsAt: Date | null;
  registrationEndsAt: Date | null;
  scheduledStartAt: Date | null;
  scheduledEndAt: Date | null;
  startedAt: Date | null;
  endedAt: Date | null;
  durationMin: number;
};

function toSchedule(c: ScheduleRow): ContestSchedule {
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

export class ContestOpsService {
  /** One lifecycle scan. Returns the ids it started/ended (for logging + tests). */
  static async tick(now: Date = new Date()): Promise<{ started: string[]; ended: string[] }> {
    const started: string[] = [];
    const ended: string[] = [];

    // START: scheduled start time reached → live.
    const startCandidates = await prisma.contest.findMany({
      where: { kind: 'official', status: { in: ['upcoming', 'registration_open'] } },
      select: scheduleSelect,
    });
    for (const c of startCandidates) {
      const start = effectiveStart(toSchedule(c));
      if (!start || now.getTime() < start.getTime()) continue;
      const r = await prisma.contest.updateMany({
        where: { id: c.id, status: { in: ['upcoming', 'registration_open'] } },
        data: { status: 'live', startedAt: c.startedAt ?? start },
      });
      if (r.count > 0) {
        started.push(c.id);
        emitContestLifecycle(c.id, 'started');
      }
    }

    // END: end time reached → ended, then finalize.
    const endCandidates = await prisma.contest.findMany({
      where: { kind: 'official', status: 'live' },
      select: scheduleSelect,
    });
    for (const c of endCandidates) {
      const end = effectiveEnd(toSchedule(c));
      if (!end || now.getTime() < end.getTime()) continue;
      const r = await prisma.contest.updateMany({
        where: { id: c.id, status: 'live' },
        data: { status: 'ended', endedAt: c.endedAt ?? end },
      });
      if (r.count > 0) {
        ended.push(c.id);
        emitContestLifecycle(c.id, 'ended');
        try {
          await enqueueFinalize(c.id);
        } catch (err) {
          logger.warn({ err, contestId: c.id }, 'finalize enqueue failed — finalizing inline');
          await this.finalize(c.id);
        }
      }
    }

    if (started.length || ended.length) logger.info({ started, ended }, '[ContestOps] lifecycle tick');
    return { started, ended };
  }

  /**
   * Final authoritative standings pass, then status → finalized. Idempotent:
   * a second call on an already-finalized contest is a no-op.
   */
  static async finalize(contestId: string): Promise<{ finalized: boolean; participants: number }> {
    const contest = await prisma.contest.findUnique({
      where: { id: contestId },
      select: { id: true, status: true, kind: true, ratingEligible: true, coinReward: true },
    });
    if (!contest || contest.kind !== 'official') return { finalized: false, participants: 0 };
    if (contest.status === 'finalized') return { finalized: true, participants: 0 };

    // Mark judging (best-effort signal; guarded).
    await prisma.contest.updateMany({ where: { id: contestId, status: 'ended' }, data: { status: 'judging' } });

    // Everyone who registered or submitted, recomputed from their judged submissions.
    const [regs, subs] = await Promise.all([
      prisma.contestRegistration.findMany({ where: { contestId }, select: { userId: true } }),
      prisma.submission.findMany({ where: { contestId }, select: { userId: true }, distinct: ['userId'] }),
    ]);
    const userIds = [...new Set([...regs.map((r) => r.userId), ...subs.map((s) => s.userId)])];
    for (const uid of userIds) await recomputeStanding(uid, contestId);

    // The finalized flip is the idempotency latch: only the first call that flips
    // ended/judging → finalized runs rating + rewards, so retries never double-pay.
    const flip = await prisma.contest.updateMany({
      where: { id: contestId, status: { in: ['ended', 'judging'] } },
      data: { status: 'finalized', finalizedAt: new Date() },
    });
    if (flip.count === 0) return { finalized: true, participants: userIds.length }; // already finalized elsewhere

    await this.applyResults(contestId, contest.ratingEligible, contest.coinReward);
    emitContestLifecycle(contestId, 'ended', { finalized: true });
    return { finalized: true, participants: userIds.length };
  }

  /**
   * Rating + rewards + immutable ContestResult / RatingHistory. Runs exactly once
   * per contest (finalize gates it behind the finalized flip), so it can safely
   * increment coins and bump ratings without a double-count guard of its own.
   */
  static async applyResults(contestId: string, ratingEligible: boolean, coinReward: number): Promise<void> {
    const standings = await prisma.contestStanding.findMany({
      where: { contestId },
      select: { userId: true, score: true, penalty: true, solvedCount: true, lastAcceptedAt: true },
    });
    if (standings.length === 0) return;

    const ranked = rankStandings(standings.map((s) => ({ userId: s.userId, score: s.score, penalty: s.penalty, lastAcceptedAt: s.lastAcceptedAt })));
    const rankByUser = new Map(ranked.map((r) => [r.userId, r.rank]));

    const users = await prisma.user.findMany({
      where: { id: { in: standings.map((s) => s.userId) } },
      select: { id: true, rating: true, maxRating: true },
    });
    const userById = new Map(users.map((u) => [u.id, u]));

    const ratingChanges = ratingEligible
      ? RatingService.computeChanges(
          standings.map((s) => ({ userId: s.userId, rating: userById.get(s.userId)?.rating ?? 1500, rank: rankByUser.get(s.userId) ?? standings.length })),
        )
      : [];
    const ratingByUser = new Map(ratingChanges.map((c) => [c.userId, c]));

    const rewards = computeCoinRewards(
      standings.map((s) => ({ userId: s.userId, rank: rankByUser.get(s.userId) ?? null, solved: s.solvedCount })),
      coinReward,
    );
    const coinsByUser = new Map(rewards.map((r) => [r.userId, r.coins]));

    const now = new Date();
    const ops: Prisma.PrismaPromise<unknown>[] = [];

    ops.push(
      prisma.contestResult.createMany({
        skipDuplicates: true,
        data: standings.map((s) => {
          const rc = ratingByUser.get(s.userId);
          return {
            contestId,
            userId: s.userId,
            rank: rankByUser.get(s.userId) ?? standings.length,
            score: s.score,
            penalty: s.penalty,
            solvedCount: s.solvedCount,
            oldRating: rc?.oldRating ?? null,
            newRating: rc?.newRating ?? null,
            ratingChange: rc?.change ?? null,
            performanceRating: rc?.performanceRating ?? null,
            coinsEarned: coinsByUser.get(s.userId) ?? 0,
          };
        }),
      }),
    );

    if (ratingChanges.length) {
      ops.push(
        prisma.ratingHistory.createMany({
          data: ratingChanges.map((c) => ({ userId: c.userId, contestId, oldRating: c.oldRating, newRating: c.newRating, change: c.change })),
        }),
      );
    }

    for (const s of standings) {
      const rc = ratingByUser.get(s.userId);
      const coins = coinsByUser.get(s.userId) ?? 0;
      const u = userById.get(s.userId);
      ops.push(
        prisma.user.update({
          where: { id: s.userId },
          data: {
            contestsPlayed: { increment: 1 },
            coins: { increment: coins },
            ...(rc ? { rating: rc.newRating, maxRating: Math.max(u?.maxRating ?? rc.newRating, rc.newRating) } : {}),
            updatedAt: now,
          },
        }),
      );
    }

    await prisma.$transaction(ops);
  }
}
