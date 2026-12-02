/*
 * Flash Arena 1v1 matches (Phase 6).
 *
 * Reuses the existing Arena model + ArenaService (unseen-problem picker, live
 * scoring, board) and layers the head-to-head lifecycle on top:
 *   createMatch → arena goes live with a shared unseen problem + both players
 *   finalizeMatch → winner, rating (RatingService), coins, RatingHistory
 *
 * finalizeMatch is idempotent: the live→ended flip is the payout latch, so a
 * retried finish never double-awards rating or coins (spec #41). No opponent
 * source code is ever emitted (spec #21).
 */
import { Prisma } from '@prisma/client';
import prisma from '../../lib/prisma';
import { ArenaService } from '../arena.service';
import { RatingService } from '../contest/rating.service';
import { PARTICIPATION_COINS } from '../contest/reward.service';
import { emitArenaFinished } from '../../realtime/io';

export const ARENA_WIN_COINS = 30;

export interface MatchMember {
  userId: string;
  solved: number;
  score: number;
  lastSolveAt: Date | null;
}

/** Winner of a 1v1: more solved, then higher score, then earlier last solve. */
export function pickWinner(a: MatchMember, b: MatchMember): { winnerId: string | null; loserId: string | null; draw: boolean } {
  const cmp = (x: MatchMember, y: MatchMember): number => {
    if (x.solved !== y.solved) return y.solved - x.solved;
    if (x.score !== y.score) return y.score - x.score;
    const xt = x.lastSolveAt ? x.lastSolveAt.getTime() : Infinity;
    const yt = y.lastSolveAt ? y.lastSolveAt.getTime() : Infinity;
    if (xt !== yt) return xt - yt; // (both-null ⇒ Infinity===Infinity ⇒ 0, a true draw)
    return 0;
  };
  const c = cmp(a, b);
  if (c === 0) return { winnerId: null, loserId: null, draw: true };
  return c < 0 ? { winnerId: a.userId, loserId: b.userId, draw: false } : { winnerId: b.userId, loserId: a.userId, draw: false };
}

async function uniqueJoinCode(): Promise<string> {
  for (let i = 0; i < 12; i++) {
    const code = String(Math.floor(100000 + Math.random() * 900000));
    if (!(await prisma.arena.findUnique({ where: { joinCode: code }, select: { id: true } }))) return code;
  }
  throw new Error('Could not allocate a join code');
}

export interface MatchPlayer {
  userId: string;
  platform?: string;
}

export class ArenaMatchService {
  /** Create a live 1v1 arena for two matched players with one shared unseen problem. */
  static async createMatch(a: MatchPlayer, b: MatchPlayer): Promise<{ id: string }> {
    const platform = a.platform ?? 'cv';
    const problems = await ArenaService.pickUnseenProblems([a.userId, b.userId], platform as never, 1);
    const arena = await prisma.arena.create({
      data: {
        ownerId: a.userId,
        name: '1v1 Flash Arena',
        joinCode: await uniqueJoinCode(),
        platform,
        durationMin: 10,
        status: 'live',
        startedAt: new Date(),
        metadata: { isMatch: true, matchStatus: 'live', players: [a.userId, b.userId] },
        problems: { create: problems },
        members: { create: [{ userId: a.userId }, { userId: b.userId }] },
      },
      select: { id: true },
    });
    return arena;
  }

  /**
   * Decide the match, apply rating + coins, and mark it finished. Idempotent:
   * only the first call that flips the arena live→ended awards anything.
   */
  static async finalizeMatch(arenaId: string): Promise<{ finalized: boolean; winnerId: string | null; draw: boolean; already?: boolean }> {
    const arena = await prisma.arena.findUnique({
      where: { id: arenaId },
      select: {
        id: true, status: true, metadata: true,
        members: { select: { userId: true, score: true, solved: true } },
      },
    });
    if (!arena) return { finalized: false, winnerId: null, draw: false };
    const meta = (arena.metadata ?? {}) as { isMatch?: boolean };
    if (!meta.isMatch || arena.members.length !== 2) return { finalized: false, winnerId: null, draw: false };

    // Latest solve time per member (tie-break).
    const solves = await prisma.arenaSolve.findMany({
      where: { arenaId },
      select: { userId: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
    });
    const lastSolveByUser = new Map<string, Date>();
    for (const s of solves) if (!lastSolveByUser.has(s.userId)) lastSolveByUser.set(s.userId, s.createdAt);

    const [ma, mb] = arena.members.map((m) => ({
      userId: m.userId,
      solved: m.solved,
      score: m.score,
      lastSolveAt: lastSolveByUser.get(m.userId) ?? null,
    }));
    const outcome = pickWinner(ma, mb);

    // Payout latch: only the first finish (live/draft → ended) awards.
    const flip = await prisma.arena.updateMany({
      where: { id: arenaId, status: { in: ['live', 'draft'] } },
      data: {
        status: 'ended',
        endedAt: new Date(),
        metadata: { ...(arena.metadata as object), matchStatus: 'finished', result: { winnerId: outcome.winnerId, draw: outcome.draw } },
      },
    });
    if (flip.count === 0) return { finalized: true, winnerId: outcome.winnerId, draw: outcome.draw, already: true };

    await this.applyRatingAndCoins(arenaId, ma, mb, outcome);
    emitArenaFinished(arenaId, { winnerId: outcome.winnerId, draw: outcome.draw });
    return { finalized: true, winnerId: outcome.winnerId, draw: outcome.draw };
  }

  private static async applyRatingAndCoins(
    arenaId: string,
    ma: MatchMember,
    mb: MatchMember,
    outcome: { winnerId: string | null; loserId: string | null; draw: boolean },
  ): Promise<void> {
    const users = await prisma.user.findMany({
      where: { id: { in: [ma.userId, mb.userId] } },
      select: { id: true, rating: true, maxRating: true },
    });
    const byId = new Map(users.map((u) => [u.id, u]));

    // Ranks: winner 1 / loser 2; a draw is two rank-1s (≈ no rating swing).
    const rankOf = (userId: string): number => (outcome.draw ? 1 : outcome.winnerId === userId ? 1 : 2);
    const changes = RatingService.computeChanges([
      { userId: ma.userId, rating: byId.get(ma.userId)?.rating ?? 1500, rank: rankOf(ma.userId) },
      { userId: mb.userId, rating: byId.get(mb.userId)?.rating ?? 1500, rank: rankOf(mb.userId) },
    ]);
    const changeById = new Map(changes.map((c) => [c.userId, c]));

    const coinsFor = (m: MatchMember): number => {
      let coins = m.solved > 0 ? PARTICIPATION_COINS : 0;
      if (!outcome.draw && outcome.winnerId === m.userId) coins += ARENA_WIN_COINS;
      return coins;
    };

    const ops: Prisma.PrismaPromise<unknown>[] = [];
    ops.push(
      prisma.ratingHistory.createMany({
        data: changes.map((c) => ({ userId: c.userId, contestId: null, oldRating: c.oldRating, newRating: c.newRating, change: c.change })),
      }),
    );
    for (const m of [ma, mb]) {
      const c = changeById.get(m.userId)!;
      const u = byId.get(m.userId);
      ops.push(
        prisma.user.update({
          where: { id: m.userId },
          data: {
            rating: c.newRating,
            maxRating: Math.max(u?.maxRating ?? c.newRating, c.newRating),
            coins: { increment: coinsFor(m) },
          },
        }),
      );
    }
    await prisma.$transaction(ops);
  }
}
