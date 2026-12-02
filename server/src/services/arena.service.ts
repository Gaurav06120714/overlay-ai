import prisma from '../lib/prisma';
import logger from '../lib/logger';
import { Server } from 'socket.io';
import { PlatformCode } from '../lib/problemLink';
import { AntiCheatService } from './anticheat.service';

/**
 * Flash Arenas service — Phase 1 (see docs/EXTENSION_MULTIPLAYER_PLAN.md).
 *
 * An owner creates an arena, friends join by 6-digit code, and the arena is
 * seeded with problems that **none of the members have solved before** — the
 * "unseen problem" generator, the patentable core of Flash Arenas.
 *
 * The live scoreboard overlay + realtime scoring are Phase 2/3. This layer stops
 * at "a real, stored arena seeded with unseen problems + join-by-code".
 */

export const MAX_MEMBERS = 8;      // flash format — small, adrenaline-fuelled groups
export const MAX_PROBLEMS = 4;     // per arena
export const MAX_NAME_LENGTH = 120;

const PLATFORMS: PlatformCode[] = ['cv', 'lc', 'cf', 'cc', 'hr'];

// Map the Problem table's PlatformType enum (full names) → our short codes,
// so a member's solved history can be compared against the candidate pool.
const ENUM_TO_CODE: Record<string, PlatformCode> = {
  leetcode: 'lc',
  codeforces: 'cf',
  codechef: 'cc',
  hackerrank: 'hr',
};

interface Candidate {
  platform: PlatformCode;
  slug: string;
  title: string;
  url: string;
  difficulty: 'easy' | 'med' | 'hard';
}

// Phase-1 curated candidate pool. Small on purpose — later phases replace this
// with a scraped/queried index per platform. LeetCode-first (the main target).
const CANDIDATE_POOL: Candidate[] = [
  { platform: 'lc', slug: 'number-of-islands', title: 'Number of Islands', url: 'https://leetcode.com/problems/number-of-islands/', difficulty: 'med' },
  { platform: 'lc', slug: 'course-schedule', title: 'Course Schedule', url: 'https://leetcode.com/problems/course-schedule/', difficulty: 'med' },
  { platform: 'lc', slug: 'coin-change', title: 'Coin Change', url: 'https://leetcode.com/problems/coin-change/', difficulty: 'med' },
  { platform: 'lc', slug: 'longest-substring-without-repeating-characters', title: 'Longest Substring Without Repeating Characters', url: 'https://leetcode.com/problems/longest-substring-without-repeating-characters/', difficulty: 'med' },
  { platform: 'lc', slug: 'merge-intervals', title: 'Merge Intervals', url: 'https://leetcode.com/problems/merge-intervals/', difficulty: 'med' },
  { platform: 'lc', slug: 'word-break', title: 'Word Break', url: 'https://leetcode.com/problems/word-break/', difficulty: 'med' },
  { platform: 'lc', slug: 'lru-cache', title: 'LRU Cache', url: 'https://leetcode.com/problems/lru-cache/', difficulty: 'hard' },
  { platform: 'lc', slug: 'trapping-rain-water', title: 'Trapping Rain Water', url: 'https://leetcode.com/problems/trapping-rain-water/', difficulty: 'hard' },
  { platform: 'lc', slug: 'two-sum', title: 'Two Sum', url: 'https://leetcode.com/problems/two-sum/', difficulty: 'easy' },
  { platform: 'lc', slug: 'valid-parentheses', title: 'Valid Parentheses', url: 'https://leetcode.com/problems/valid-parentheses/', difficulty: 'easy' },
];

const ARENA_SELECT = {
  id: true,
  ownerId: true,
  name: true,
  joinCode: true,
  platform: true,
  durationMin: true,
  status: true,
  startedAt: true,
  endedAt: true,
  createdAt: true,
} as const;

const MEMBER_SELECT = {
  id: true,
  score: true,
  solved: true,
  joinedAt: true,
  user: { select: { id: true, handle: true, displayName: true, avatarUrl: true } },
} as const;

const withRelations = {
  ...ARENA_SELECT,
  problems: { orderBy: { order: 'asc' as const } },
  members: { select: MEMBER_SELECT, orderBy: { score: 'desc' as const } },
};

/** Allocate a unique 6-digit join code (retries on the rare collision). */
async function uniqueJoinCode(): Promise<string> {
  for (let i = 0; i < 12; i++) {
    const code = String(Math.floor(100000 + Math.random() * 900000));
    const exists = await prisma.arena.findUnique({ where: { joinCode: code }, select: { id: true } });
    if (!exists) return code;
  }
  throw new Error('Could not allocate a join code');
}

export class ArenaService {
  /**
   * The "unseen problem" generator: pick `count` problems that NONE of the
   * given members have solved, cross-referencing each member's solved history
   * in the Problem table. Falls back to already-seen candidates only if the
   * unseen pool can't fill the arena, so creation never fails.
   */
  static async pickUnseenProblems(memberIds: string[], platform: PlatformCode, count: number) {
    // Build the union of every member's solved problems as `${code}:${slug}` keys.
    const solved = await prisma.problem.findMany({
      where: { userId: { in: memberIds } },
      select: { platform: true, slug: true },
    });
    const seen = new Set(
      solved.map((p) => `${ENUM_TO_CODE[p.platform] ?? p.platform}:${p.slug}`),
    );

    const pool = platform === 'cv'
      ? CANDIDATE_POOL
      : CANDIDATE_POOL.filter((c) => c.platform === platform);

    const unseen = pool.filter((c) => !seen.has(`${c.platform}:${c.slug}`)).sort(() => Math.random() - 0.5);
    // Prefer unseen; top up from the rest only if we couldn't fill the arena.
    const chosen = [...unseen];
    if (chosen.length < count) {
      const shuffledPool = [...pool].sort(() => Math.random() - 0.5);
      for (const c of shuffledPool) {
        if (chosen.length >= count) break;
        if (!chosen.includes(c)) chosen.push(c);
      }
    }
    return chosen.slice(0, count).map((c, i) => ({
      title: c.title,
      platform: c.platform,
      slug: c.slug,
      url: c.url,
      difficulty: c.difficulty,
      order: i,
    }));
  }

  /** Create an arena owned by the caller, seeded with unseen problems. */
  static async create(userId: string, input: { name?: string; platform?: string; durationMin?: number; tournamentId?: string }) {
    const name = (input.name || '').trim();
    if (!name) throw new Error('Arena name is required');
    if (name.length > MAX_NAME_LENGTH) throw new Error('Arena name too long');

    const platform = (PLATFORMS as string[]).includes(input.platform ?? '') ? (input.platform as PlatformCode) : 'cv';
    const durationMin = Number.isFinite(input.durationMin)
      ? Math.max(5, Math.min(60, Math.floor(input.durationMin!)))
      : 15;

    // Owner is member #1; seed the board against the owner's own solved history.
    const problems = await this.pickUnseenProblems([userId], platform, MAX_PROBLEMS);

    return prisma.arena.create({
      data: {
        ownerId: userId,
        name,
        joinCode: await uniqueJoinCode(),
        platform,
        durationMin,
        ...(input.tournamentId ? { tournamentId: input.tournamentId } : {}),
        problems: { create: problems },
        members: { create: { userId } },
      },
      select: withRelations,
    });
  }

  /** Join an arena by its 6-digit code. Idempotent — re-joining is a no-op. */
  static async joinByCode(userId: string, rawCode: string) {
    const code = String(rawCode || '').trim();
    if (!/^\d{6}$/.test(code)) throw new Error('Enter a valid 6-digit code');

    const arena = await prisma.arena.findUnique({
      where: { joinCode: code },
      select: { id: true, status: true, _count: { select: { members: true } } },
    });
    if (!arena) throw new Error('No arena found for that code');
    if (arena.status === 'ended') throw new Error('This arena has already ended');

    const already = await prisma.arenaMember.findUnique({
      where: { arenaId_userId: { arenaId: arena.id, userId } },
      select: { id: true },
    });
    if (!already && arena._count.members >= MAX_MEMBERS) throw new Error('This arena is full');

    await prisma.arenaMember.upsert({
      where: { arenaId_userId: { arenaId: arena.id, userId } },
      create: { arenaId: arena.id, userId },
      update: {},
    });
    return prisma.arena.findUnique({ where: { id: arena.id }, select: withRelations });
  }

  /** List arenas the caller is a member of (owner included), newest first. */
  static async list(userId: string) {
    const arenas = await prisma.arena.findMany({
      where: { members: { some: { userId } } },
      orderBy: { createdAt: 'desc' },
      take: 100,
      select: { ...ARENA_SELECT, _count: { select: { problems: true, members: true } } },
    });
    return {
      arenas: arenas.map(({ _count, ...a }) => ({ ...a, problemCount: _count.problems, memberCount: _count.members })),
    };
  }

  /** Fetch one arena the caller belongs to, with problems + members. Throws if not a member. */
  static async get(userId: string, id: string) {
    const arena = await prisma.arena.findFirst({
      where: { id, members: { some: { userId } } },
      select: withRelations,
    });
    if (!arena) throw new Error('Arena not found');
    return arena;
  }

  /** Start the arena (owner only): status → live, stamp startedAt. */
  static async start(userId: string, id: string) {
    const owned = await prisma.arena.findFirst({ where: { id, ownerId: userId }, select: { id: true, status: true } });
    if (!owned) throw new Error('Arena not found');
    if (owned.status !== 'draft') throw new Error('Arena already started');
    await prisma.arena.update({ where: { id }, data: { status: 'live', startedAt: new Date() } });
    return this.get(userId, id);
  }

  /** Leave an arena. The owner can't leave — they must delete it instead. */
  static async leave(userId: string, id: string) {
    const arena = await prisma.arena.findUnique({ where: { id }, select: { ownerId: true } });
    if (!arena) throw new Error('Arena not found');
    if (arena.ownerId === userId) throw new Error("Owner can't leave — delete the arena instead");
    await prisma.arenaMember.deleteMany({ where: { arenaId: id, userId } });
    return { left: true };
  }

  /**
   * Phase 3 — server-authoritative solve. Reported by the extension overlay from a
   * real Accepted verdict, but the SERVER decides the points:
   *  • the slug must belong to a live arena the caller is in;
   *  • scoring is idempotent per (member, problem) via the ArenaSolve @@unique;
   *  • points = difficulty base × time-decay + first-blood bonus;
   *  • anti-cheat: arena problems are meant to be *unseen* — if the user had already
   *    solved this slug before, the solve is flagged and worth 0 points;
   *  • anti-cheat (Phase 7): when submission `code` accompanies the solve it is
   *    snapshotted and compared against prior solutions of the same problem from
   *    other participants (see AntiCheatService.enforceCodeSimilarity). `io` is
   *    optional so pure-scoring callers still get enforcement, just no broadcast.
   */
  static async recordSolve(
    userId: string,
    arenaId: string,
    slug: string,
    code?: string,
    io: Server | null = null
  ) {
    const cleanSlug = String(slug || '').trim().toLowerCase();
    if (!cleanSlug) return this.board(arenaId);

    const arena = await prisma.arena.findFirst({
      where: { id: arenaId, members: { some: { userId } } },
      select: { id: true, status: true, startedAt: true, durationMin: true, problems: { select: { slug: true, difficulty: true } } },
    });
    if (!arena) throw new Error('Arena not found');
    if (arena.status !== 'live') throw new Error('Arena is not live');

    const problem = arena.problems.find((p) => p.slug && p.slug === cleanSlug);
    if (!problem) return this.board(arenaId); // solve for a problem not in this arena — ignore

    // Anti-cheat + first-blood signals.
    const [preSolved, priorSolve] = await Promise.all([
      prisma.problem.findFirst({ where: { userId, slug: cleanSlug }, select: { id: true } }),
      prisma.arenaSolve.findFirst({ where: { arenaId, slug: cleanSlug }, select: { id: true } }),
    ]);
    const flagged = !!preSolved;
    const firstBlood = !priorSolve;
    const points = flagged ? 0 : this.scoreFor(problem.difficulty, arena.startedAt, arena.durationMin, firstBlood);

    let solveId: string;
    try {
      const created = await prisma.arenaSolve.create({ data: { arenaId, userId, slug: cleanSlug, points, firstBlood, flagged } });
      solveId = created.id;
    } catch (err: unknown) {
      if ((err as { code?: string })?.code === 'P2002') return this.board(arenaId); // already scored — idempotent
      throw err;
    }

    await prisma.arenaMember.update({
      where: { arenaId_userId: { arenaId, userId } },
      data: { solved: { increment: 1 }, ...(points > 0 ? { score: { increment: points } } : {}) },
    });

    if (typeof code === 'string' && code.trim().length > 0) {
      try {
        await AntiCheatService.enforceCodeSimilarity(io, {
          arenaId,
          solveId,
          userId,
          slug: cleanSlug,
          code,
        });
      } catch (err) {
        // Enforcement must never break scoring; the snapshot stays partial.
        logger.warn({ err, arenaId, userId, slug: cleanSlug }, 'code-similarity check failed');
      }
    }
    return this.board(arenaId);
  }

  /** Difficulty base × linear time-decay (100%→50% over the arena) + first-blood bonus. */
  private static scoreFor(difficulty: string, startedAt: Date | null, durationMin: number, firstBlood: boolean): number {
    const base = difficulty === 'hard' ? 300 : difficulty === 'easy' ? 100 : 200;
    let factor = 1;
    if (startedAt) {
      const elapsedMin = (Date.now() - new Date(startedAt).getTime()) / 60000;
      const frac = Math.max(0, Math.min(1, elapsedMin / Math.max(1, durationMin)));
      factor = 1 - 0.5 * frac;
    }
    return Math.round(base * factor) + (firstBlood ? 50 : 0);
  }

  /** Finish an arena (owner only): freeze it → status ended. Returns the final results. */
  static async end(userId: string, id: string) {
    const owned = await prisma.arena.findFirst({ where: { id, ownerId: userId }, select: { id: true, status: true } });
    if (!owned) throw new Error('Arena not found');
    if (owned.status !== 'ended') {
      await prisma.arena.update({ where: { id }, data: { status: 'ended', endedAt: new Date() } });
    }
    return this.get(userId, id);
  }

  /** The live board for an arena (members ranked by score, then solved). */
  static async board(arenaId: string) {
    const rows = await prisma.arenaMember.findMany({
      where: { arenaId },
      orderBy: [{ score: 'desc' }, { solved: 'desc' }],
      select: { score: true, solved: true, user: { select: { id: true, handle: true, displayName: true, avatarUrl: true } } },
    });
    return rows.map((r) => ({ ...r.user, score: r.score, solved: r.solved }));
  }

  /** Delete an arena (owner only). Cascades to members + problems. */
  static async remove(userId: string, id: string) {
    const owned = await prisma.arena.findFirst({ where: { id, ownerId: userId }, select: { id: true } });
    if (!owned) throw new Error('Arena not found');
    await prisma.arena.delete({ where: { id } });
    return { deleted: true };
  }
}
