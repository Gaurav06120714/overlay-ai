import prisma from '../lib/prisma';
import { looksLikeUrl, parseProblemLink, PlatformCode, Difficulty } from '../lib/problemLink';
import { StatementService } from './statement.service';

// Allowed enum-ish values, validated in the service so the controller stays thin.
const PLATFORMS: PlatformCode[] = ['cv', 'lc', 'cf', 'cc', 'hr'];
const DIFFICULTIES: Difficulty[] = ['easy', 'med', 'hard'];
const FILTERS = ['all', 'easy', 'med', 'hard'];
const STATUSES = ['draft', 'live', 'ended'] as const;

export const MAX_NAME_LENGTH = 120;
export const MAX_PROBLEMS = 6;
export const MAX_INVITES = 20;

// A problem can be added either by pasting a URL or by explicit fields.
export interface ProblemInput {
  url?: string;
  title?: string;
  platform?: string;
  difficulty?: string;
}
export interface CreateContestInput {
  name?: string;
  platform?: string;
  durationMin?: number;
  difficulty?: string;
  invites?: string[];
  problems?: ProblemInput[];
}
export interface UpdateContestInput {
  name?: string;
  platform?: string;
  durationMin?: number;
  difficulty?: string;
  invites?: string[];
  status?: string;
}

const CONTEST_SELECT = {
  id: true,
  name: true,
  joinCode: true,
  platform: true,
  durationMin: true,
  difficulty: true,
  status: true,
  invites: true,
  startedAt: true,
  endedAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

interface ProblemRow {
  title: string;
  platform: string;
  url: string | null;
  difficulty: string;
  statementHtml: string | null;
  order: number;
}

/** Normalize + validate a single problem input into a row shape. Throws safe errors. */
function normalizeProblem(input: ProblemInput, order: number): ProblemRow {
  if (input.url && looksLikeUrl(input.url)) {
    const parsed = parseProblemLink(input.url);
    return {
      title: parsed.title,
      platform: parsed.platform,
      url: parsed.url,
      difficulty: parsed.difficulty,
      statementHtml: null,
      order,
    };
  }
  const title = (input.title || '').trim();
  if (!title) throw new Error('Problem needs a title or a valid URL');
  const platform = (PLATFORMS as string[]).includes(input.platform ?? '') ? (input.platform as string) : 'cv';
  const difficulty = (DIFFICULTIES as string[]).includes(input.difficulty ?? '') ? (input.difficulty as string) : 'med';
  return { title, platform, url: input.url?.trim() || null, difficulty, statementHtml: null, order };
}

/**
 * Best-effort enrichment: for URL-backed problems, fetch the sanitized statement
 * (and refine difficulty) from the source platform. Failures are swallowed so a
 * flaky upstream never blocks contest creation — the problem is still stored.
 */
async function enrichStatements(problems: ProblemRow[]): Promise<void> {
  await Promise.all(
    problems.map(async (p) => {
      if (!p.url) return;
      const fetched = await StatementService.fetch(p.platform as PlatformCode, p.url);
      if (fetched) {
        p.statementHtml = fetched.statementHtml;
        if (fetched.difficulty) p.difficulty = fetched.difficulty;
      }
    }),
  );
}

function cleanInvites(invites?: string[]): string[] {
  if (!Array.isArray(invites)) return [];
  const seen = new Set<string>();
  for (const raw of invites) {
    const v = String(raw || '').trim();
    if (v) seen.add(v);
    if (seen.size >= MAX_INVITES) break;
  }
  return [...seen];
}

const PARTICIPANT_SELECT = {
  id: true,
  score: true,
  solved: true,
  joinedAt: true,
  user: { select: { id: true, handle: true, displayName: true, avatarUrl: true } },
} as const;

/** Allocate a unique 6-digit join code (retries on the rare collision). */
async function uniqueJoinCode(): Promise<string> {
  for (let i = 0; i < 12; i++) {
    const code = String(Math.floor(100000 + Math.random() * 900000));
    const exists = await prisma.contest.findUnique({ where: { joinCode: code }, select: { id: true } });
    if (!exists) return code;
  }
  throw new Error('Could not allocate a join code');
}

export class ContestService {
  /** Create a contest owned by the caller, with optional problems + invites. */
  static async create(userId: string, input: CreateContestInput) {
    const name = (input.name || '').trim();
    if (!name) throw new Error('Contest name is required');
    if (name.length > MAX_NAME_LENGTH) throw new Error('Contest name too long');

    const platform = (PLATFORMS as string[]).includes(input.platform ?? '') ? (input.platform as string) : 'cv';
    const difficulty = FILTERS.includes(input.difficulty || '') ? (input.difficulty as string) : 'all';
    const durationMin = Number.isFinite(input.durationMin) ? Math.max(5, Math.min(1440, Math.floor(input.durationMin!))) : 60;

    const rawProblems = Array.isArray(input.problems) ? input.problems : [];
    if (rawProblems.length > MAX_PROBLEMS) throw new Error('A contest can have at most 6 problems');
    const problems = rawProblems.map((p, i) => normalizeProblem(p, i));
    await enrichStatements(problems);

    return prisma.contest.create({
      data: {
        ownerId: userId,
        name,
        joinCode: await uniqueJoinCode(),
        platform,
        difficulty,
        durationMin,
        invites: cleanInvites(input.invites),
        problems: problems.length ? { create: problems } : undefined,
        participants: { create: { userId } }, // owner is participant #1
      },
      select: {
        ...CONTEST_SELECT,
        problems: { orderBy: { order: 'asc' } },
        participants: { select: PARTICIPANT_SELECT, orderBy: { score: 'desc' } },
      },
    });
  }

  /**
   * Join a contest by its 6-digit code (any signed-in user, not just the owner).
   * Idempotent — re-joining returns the same contest.
   */
  static async joinByCode(userId: string, rawCode: string) {
    const code = String(rawCode || '').trim();
    if (!/^\d{6}$/.test(code)) throw new Error('Enter a valid 6-digit code');
    const contest = await prisma.contest.findUnique({ where: { joinCode: code }, select: { id: true } });
    if (!contest) throw new Error('No contest found for that code');
    await prisma.contestParticipant.upsert({
      where: { contestId_userId: { contestId: contest.id, userId } },
      create: { contestId: contest.id, userId },
      update: {},
    });
    return prisma.contest.findUnique({
      where: { id: contest.id },
      select: {
        ...CONTEST_SELECT,
        problems: { orderBy: { order: 'asc' } },
        participants: { select: PARTICIPANT_SELECT, orderBy: { score: 'desc' } },
      },
    });
  }

  /** List the caller's contests (newest first) with a problem count. */
  static async list(userId: string) {
    const contests = await prisma.contest.findMany({
      where: { ownerId: userId },
      orderBy: { createdAt: 'desc' },
      take: 100,
      select: { ...CONTEST_SELECT, _count: { select: { problems: true, participants: true } } },
    });
    return {
      contests: contests.map(({ _count, ...c }) => ({ ...c, problemCount: _count.problems, participantCount: _count.participants })),
    };
  }

  /** Fetch one contest owned by the caller, with problems + participants. Throws if missing. */
  static async get(userId: string, id: string) {
    const contest = await prisma.contest.findFirst({
      where: { id, ownerId: userId },
      select: {
        ...CONTEST_SELECT,
        problems: { orderBy: { order: 'asc' } },
        participants: { select: PARTICIPANT_SELECT, orderBy: { score: 'desc' } },
      },
    });
    if (!contest) throw new Error('Contest not found');
    return contest;
  }

  /** Owner-scoped existence check → throws 'Contest not found'. */
  private static async assertOwned(userId: string, id: string) {
    const owned = await prisma.contest.findFirst({ where: { id, ownerId: userId }, select: { id: true } });
    if (!owned) throw new Error('Contest not found');
  }

  /** Update mutable fields of a contest the caller owns. */
  static async update(userId: string, id: string, input: UpdateContestInput) {
    await this.assertOwned(userId, id);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const data: any = {};
    if (input.name !== undefined) {
      const name = input.name.trim();
      if (!name) throw new Error('Contest name is required');
      if (name.length > MAX_NAME_LENGTH) throw new Error('Contest name too long');
      data.name = name;
    }
    if (input.platform !== undefined && (PLATFORMS as string[]).includes(input.platform)) data.platform = input.platform;
    if (input.difficulty !== undefined && FILTERS.includes(input.difficulty)) data.difficulty = input.difficulty;
    if (input.durationMin !== undefined && Number.isFinite(input.durationMin)) {
      data.durationMin = Math.max(5, Math.min(1440, Math.floor(input.durationMin)));
    }
    if (input.invites !== undefined) data.invites = cleanInvites(input.invites);
    if (input.status !== undefined) {
      if (!(STATUSES as readonly string[]).includes(input.status)) throw new Error('Invalid contest status');
      data.status = input.status;
      if (input.status === 'live') data.startedAt = new Date();
      if (input.status === 'ended') data.endedAt = new Date();
    }

    return prisma.contest.update({
      where: { id },
      data,
      select: { ...CONTEST_SELECT, problems: { orderBy: { order: 'asc' } } },
    });
  }

  /** Delete a contest the caller owns (problems cascade). */
  static async remove(userId: string, id: string) {
    await this.assertOwned(userId, id);
    await prisma.contest.delete({ where: { id } });
    return { ok: true };
  }

  /** Add one problem (by URL or explicit fields) to a contest the caller owns. */
  static async addProblem(userId: string, contestId: string, input: ProblemInput) {
    await this.assertOwned(userId, contestId);
    const count = await prisma.contestProblem.count({ where: { contestId } });
    if (count >= MAX_PROBLEMS) throw new Error('A contest can have at most 6 problems');
    const problem = normalizeProblem(input, count);
    await enrichStatements([problem]);
    return prisma.contestProblem.create({ data: { ...problem, contestId } });
  }

  /** Remove a problem from a contest the caller owns. */
  static async removeProblem(userId: string, contestId: string, problemId: string) {
    await this.assertOwned(userId, contestId);
    const deleted = await prisma.contestProblem.deleteMany({ where: { id: problemId, contestId } });
    if (deleted.count === 0) throw new Error('Problem not found');
    return { ok: true };
  }
}
