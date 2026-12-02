/*
 * Redis-backed live contest leaderboard (Phase 3).
 *
 * On each judged submission we update ONE participant's entry in a Redis hash —
 * never a full-table scan. Reads rank the cached rows with the pure
 * `rankStandings` helper. Redis is the fast cache; ContestStanding (DB) is the
 * durable source, so a cache flush or a Redis outage degrades to a DB read
 * (spec #40: fail gracefully when Redis is unavailable).
 *
 * Key: contest:{id}:standings  (HASH field=userId → JSON row, TTL refreshed)
 */
import prisma from '../../lib/prisma';
import { redis } from '../../lib/redis';
import logger from '../../lib/logger';
import { rankStandings } from './scoring.service';

const TTL_SECONDS = 6 * 60 * 60; // contests are time-bounded; 6h covers long ones

export interface BoardUser {
  handle: string;
  displayName: string | null;
  avatarUrl: string | null;
}
export interface StandingLike {
  score: number;
  penalty: number;
  solvedCount: number;
  lastAcceptedAt: Date | null;
  perProblem: unknown;
}
interface CachedRow {
  userId: string;
  score: number;
  penalty: number;
  solved: number;
  lastAcceptedAt: string | null;
  perProblem: unknown;
  user: BoardUser;
}
export interface RankedBoardRow {
  rank: number | null;
  userId: string;
  user: BoardUser;
  score: number;
  penalty: number;
  solved: number;
  perProblem: unknown;
}

function key(contestId: string): string {
  return `contest:${contestId}:standings`;
}

function rankRows(rows: CachedRow[]): RankedBoardRow[] {
  const ranked = rankStandings(
    rows.map((r) => ({
      userId: r.userId,
      score: r.score,
      penalty: r.penalty,
      lastAcceptedAt: r.lastAcceptedAt ? new Date(r.lastAcceptedAt) : null,
    })),
  );
  const rankByUser = new Map(ranked.map((r) => [r.userId, r.rank]));
  return rows
    .map((r) => ({
      rank: rankByUser.get(r.userId) ?? null,
      userId: r.userId,
      user: r.user,
      score: r.score,
      penalty: r.penalty,
      solved: r.solved,
      perProblem: r.perProblem,
    }))
    .sort((a, b) => (a.rank ?? 1e9) - (b.rank ?? 1e9));
}

export class ContestLeaderboardService {
  /** Upsert one participant's row into the Redis cache. Never throws. */
  static async update(contestId: string, userId: string, standing: StandingLike, user?: BoardUser): Promise<void> {
    try {
      const u = user ?? (await prisma.user.findUnique({
        where: { id: userId },
        select: { handle: true, displayName: true, avatarUrl: true },
      }));
      if (!u) return;
      const row: CachedRow = {
        userId,
        score: standing.score,
        penalty: standing.penalty,
        solved: standing.solvedCount,
        lastAcceptedAt: standing.lastAcceptedAt ? standing.lastAcceptedAt.toISOString() : null,
        perProblem: standing.perProblem,
        user: { handle: u.handle, displayName: u.displayName, avatarUrl: u.avatarUrl },
      };
      const k = key(contestId);
      await redis.hset(k, userId, JSON.stringify(row));
      await redis.expire(k, TTL_SECONDS);
    } catch (err) {
      logger.warn({ err, contestId }, 'leaderboard cache update failed (DB row is still authoritative)');
    }
  }

  /**
   * Ranked board. Tries Redis first; on a cold cache warms it from the DB; on a
   * Redis error reads standings straight from the DB.
   */
  static async getBoard(contestId: string): Promise<RankedBoardRow[]> {
    try {
      const raw = await redis.hgetall(key(contestId));
      const rows = Object.values(raw).map((v) => JSON.parse(v) as CachedRow);
      if (rows.length > 0) return rankRows(rows);
      return this.warmFromDb(contestId);
    } catch (err) {
      logger.warn({ err, contestId }, 'leaderboard cache read failed — falling back to DB');
      return this.fromDb(contestId);
    }
  }

  /** Load DB standings into the cache and return them ranked (cold-start path). */
  static async warmFromDb(contestId: string): Promise<RankedBoardRow[]> {
    const rows = await this.dbRows(contestId);
    if (rows.length === 0) return [];
    try {
      const k = key(contestId);
      const flat: string[] = [];
      for (const r of rows) flat.push(r.userId, JSON.stringify(r));
      await redis.hset(k, ...flat);
      await redis.expire(k, TTL_SECONDS);
    } catch (err) {
      logger.warn({ err, contestId }, 'leaderboard cache warm failed');
    }
    return rankRows(rows);
  }

  /** DB-only ranked board (used when Redis is down). */
  static async fromDb(contestId: string): Promise<RankedBoardRow[]> {
    return rankRows(await this.dbRows(contestId));
  }

  private static async dbRows(contestId: string): Promise<CachedRow[]> {
    const standings = await prisma.contestStanding.findMany({
      where: { contestId },
      select: {
        userId: true,
        score: true,
        penalty: true,
        solvedCount: true,
        lastAcceptedAt: true,
        perProblem: true,
        user: { select: { handle: true, displayName: true, avatarUrl: true } },
      },
    });
    return standings.map((s) => ({
      userId: s.userId,
      score: s.score,
      penalty: s.penalty,
      solved: s.solvedCount,
      lastAcceptedAt: s.lastAcceptedAt ? s.lastAcceptedAt.toISOString() : null,
      perProblem: s.perProblem,
      user: s.user,
    }));
  }

  static async clear(contestId: string): Promise<void> {
    try {
      await redis.del(key(contestId));
    } catch {
      /* best-effort */
    }
  }

  /** Drop one participant from the live board (e.g. on disqualification). */
  static async removeParticipant(contestId: string, userId: string): Promise<void> {
    try {
      await redis.hdel(key(contestId), userId);
    } catch {
      /* best-effort */
    }
  }
}
