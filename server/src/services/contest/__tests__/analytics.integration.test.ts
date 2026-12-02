/*
 * Phase 10 analytics — contest dashboard + user performance, against local
 * Postgres (self-skips without a DB).
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import net from 'net';
import type { PrismaClient } from '@prisma/client';

function tcpReachable(host = '127.0.0.1', port = 5432, timeout = 500): Promise<boolean> {
  return new Promise((resolve) => {
    const s = new net.Socket();
    s.setTimeout(timeout);
    s.once('connect', () => { s.destroy(); resolve(true); });
    s.once('timeout', () => { s.destroy(); resolve(false); });
    s.once('error', () => resolve(false));
    s.connect(port, host);
  });
}

let ready = false;
let prisma: PrismaClient;
let analytics: typeof import('../contest-analytics.service');
let perf: typeof import('../user-analytics.service');
const CONTEST_IDS: string[] = [];
const USER_IDS: string[] = [];
const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL || 'postgresql://overlay:overlay@localhost:5432/overlay';
let codeSeq = 400000;

beforeAll(async () => {
  if (!(await tcpReachable())) return;
  ready = true;
  process.env.DATABASE_URL = TEST_DATABASE_URL;
  prisma = (await import('../../../lib/prisma')).default;
  analytics = await import('../contest-analytics.service');
  perf = await import('../user-analytics.service');
});

afterAll(async () => {
  if (!ready) return;
  await prisma.aiHintLog.deleteMany({ where: { contestId: { in: CONTEST_IDS } } }).catch(() => {});
  for (const id of CONTEST_IDS) await prisma.contest.delete({ where: { id } }).catch(() => {});
  for (const id of USER_IDS) await prisma.user.delete({ where: { id } }).catch(() => {});
});

async function mkUser(data: Record<string, unknown> = {}) {
  const u = await prisma.user.create({ data: { handle: `an_${Math.random().toString(36).slice(2, 9)}`, ...data }, select: { id: true } });
  USER_IDS.push(u.id);
  return u.id;
}

describe('ContestAnalyticsService', () => {
  it('aggregates participation, verdicts, languages, per-problem, hints', async () => {
    if (!ready) { expect(true).toBe(true); return; }
    const owner = await mkUser({ role: 'contest_creator' });
    const u1 = await mkUser();
    const u2 = await mkUser();
    const start = new Date(Date.now() - 3600_000);
    const c = await prisma.contest.create({
      data: { ownerId: owner, kind: 'official', name: 'Ana', joinCode: String(codeSeq++), status: 'ended', startedAt: start, problems: { create: [{ title: 'P', order: 0 }] } },
      select: { id: true, problems: { select: { id: true } } },
    });
    CONTEST_IDS.push(c.id);
    const pid = c.problems[0].id;
    await prisma.contestRegistration.createMany({ data: [{ contestId: c.id, userId: u1 }, { contestId: c.id, userId: u2 }] });
    await prisma.submission.createMany({
      data: [
        { contestId: c.id, contestProblemId: pid, userId: u1, language: 'python', sourceCode: 'x', submissionNumber: 1, status: 'wrong_answer', createdAt: new Date(start.getTime() + 60_000) },
        { contestId: c.id, contestProblemId: pid, userId: u1, language: 'python', sourceCode: 'x', submissionNumber: 2, status: 'accepted', createdAt: new Date(start.getTime() + 120_000) },
        { contestId: c.id, contestProblemId: pid, userId: u2, language: 'cpp', sourceCode: 'x', submissionNumber: 1, status: 'wrong_answer', createdAt: new Date(start.getTime() + 90_000) },
      ],
    });
    await prisma.contestResult.createMany({
      data: [
        { contestId: c.id, userId: u1, rank: 1, score: 100, penalty: 2, solvedCount: 1, ratingChange: 20 },
        { contestId: c.id, userId: u2, rank: 2, score: 0, penalty: 0, solvedCount: 0, ratingChange: -10 },
      ],
    });
    await prisma.aiHintLog.create({ data: { contestId: c.id, userId: u1, contestProblemId: pid, level: 2 } });

    const a = await analytics.ContestAnalyticsService.getAnalytics(c.id);
    expect(a.participation).toMatchObject({ registrations: 2, participants: 2, solvers: 1, completionRate: 0.5 });
    expect(a.submissions.total).toBe(3);
    expect(a.submissions.verdictDistribution).toMatchObject({ accepted: 1, wrong_answer: 2 });
    expect(a.submissions.languageDistribution).toMatchObject({ python: 2, cpp: 1 });
    expect(a.perProblem[0]).toMatchObject({ attempted: 2, solved: 1, solveRate: 0.5, avgAttemptsToSolve: 2 });
    expect(a.perProblem[0].avgSolveTimeSec).toBe(120); // u1 solved 120s after start
    expect(a.scoring).toMatchObject({ avgScore: 50, maxScore: 100, avgRatingChange: 5 });
    expect(a.aiHints).toMatchObject({ total: 1, byLevel: { '2': 1 } });
  });
});

describe('UserAnalyticsService', () => {
  it('summarises a user\'s contest record + topics + rating graph', async () => {
    if (!ready) { expect(true).toBe(true); return; }
    const owner = await mkUser({ role: 'contest_creator' });
    const player = await mkUser({ rating: 1600, maxRating: 1650, contestsPlayed: 2 });
    // Two contests → two results (ContestResult is unique per contest+user).
    const c1 = await prisma.contest.create({ data: { ownerId: owner, kind: 'official', name: 'R1', joinCode: String(codeSeq++) }, select: { id: true } });
    const c2 = await prisma.contest.create({ data: { ownerId: owner, kind: 'official', name: 'R2', joinCode: String(codeSeq++) }, select: { id: true } });
    CONTEST_IDS.push(c1.id, c2.id);
    await prisma.contestResult.createMany({
      data: [
        { contestId: c1.id, userId: player, rank: 1, score: 100, penalty: 0, solvedCount: 2, ratingChange: 30 },
        { contestId: c2.id, userId: player, rank: 3, score: 50, penalty: 5, solvedCount: 1, ratingChange: -5 },
      ],
    });
    await prisma.ratingHistory.createMany({
      data: [
        { userId: player, contestId: c1.id, oldRating: 1500, newRating: 1530, change: 30 },
        { userId: player, contestId: c2.id, oldRating: 1530, newRating: 1525, change: -5 },
      ],
    });
    // Two captured problems for topic strengths (needs a connection).
    const conn = await prisma.connection.create({ data: { userId: player, platform: 'leetcode', username: 'x' }, select: { id: true } });
    await prisma.problem.createMany({
      data: [
        { userId: player, connectionId: conn.id, platform: 'leetcode', number: '1', slug: 'a', title: 'A', topics: ['DP', 'Graphs'] },
        { userId: player, connectionId: conn.id, platform: 'leetcode', number: '2', slug: 'b', title: 'B', topics: ['DP'] },
      ],
    });

    const p = await perf.UserAnalyticsService.getPerformance(player);
    expect(p.rating).toMatchObject({ current: 1600, max: 1650, contestsPlayed: 2 });
    expect(p.record).toMatchObject({ contests: 2, wins: 1, winRate: 0.5, avgRank: 2, bestRank: 1, avgScore: 75 });
    expect(p.problemsSolved).toBe(2);
    expect(p.strongestTopics[0]).toMatchObject({ topic: 'DP', count: 2 });
    expect(p.ratingGraph).toHaveLength(2);
    expect(p.recentContests.length).toBeGreaterThanOrEqual(1);
  });
});
