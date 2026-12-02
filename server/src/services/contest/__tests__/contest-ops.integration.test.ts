/*
 * Lifecycle scanner + finalization (Phase 4), against local Postgres (self-skips
 * without a DB). The queue is mocked so no BullMQ/Redis worker is needed, and
 * realtime emits are no-ops (no socket server in tests).
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import net from 'net';
import type { PrismaClient } from '@prisma/client';

vi.mock('../../../jobs/contest-queue', () => ({
  enqueueJudge: vi.fn().mockResolvedValue('j'),
  enqueueFinalize: vi.fn().mockResolvedValue('f'),
}));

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
let ops: typeof import('../contest-ops.service');
const CONTEST_IDS: string[] = [];
const USER_IDS: string[] = [];
const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL || 'postgresql://overlay:overlay@localhost:5432/overlay';

beforeAll(async () => {
  if (!(await tcpReachable())) return;
  ready = true;
  process.env.DATABASE_URL = TEST_DATABASE_URL;
  prisma = (await import('../../../lib/prisma')).default;
  ops = await import('../contest-ops.service');
});

afterAll(async () => {
  if (!ready) return;
  for (const id of CONTEST_IDS) await prisma.contest.delete({ where: { id } }).catch(() => {});
  for (const id of USER_IDS) await prisma.user.delete({ where: { id } }).catch(() => {});
});

let codeSeq = 100000;
async function mkContest(data: Record<string, unknown>) {
  const owner = await prisma.user.create({ data: { handle: `o_${Math.random().toString(36).slice(2, 9)}`, role: 'contest_creator' as never }, select: { id: true } });
  USER_IDS.push(owner.id);
  const c = await prisma.contest.create({
    data: { ownerId: owner.id, kind: 'official', name: 'Ops', joinCode: String(codeSeq++), durationMin: 60, ...data },
    select: { id: true, status: true },
  });
  CONTEST_IDS.push(c.id);
  return c;
}

describe('ContestOps lifecycle', () => {
  it('tick() starts contests whose start time has passed', async () => {
    if (!ready) { expect(true).toBe(true); return; }
    const c = await mkContest({ status: 'upcoming', scheduledStartAt: new Date(Date.now() - 60000) });
    const res = await ops.ContestOpsService.tick(new Date());
    expect(res.started).toContain(c.id);
    const after = await prisma.contest.findUnique({ where: { id: c.id }, select: { status: true, startedAt: true } });
    expect(after?.status).toBe('live');
    expect(after?.startedAt).toBeTruthy();
  });

  it('tick() ends contests past their end time (and is idempotent)', async () => {
    if (!ready) { expect(true).toBe(true); return; }
    const c = await mkContest({ status: 'live', startedAt: new Date(Date.now() - 2 * 3600_000), durationMin: 60 });
    const res = await ops.ContestOpsService.tick(new Date());
    expect(res.ended).toContain(c.id);
    expect((await prisma.contest.findUnique({ where: { id: c.id }, select: { status: true } }))?.status).toBe('ended');
    // A second tick does nothing to it (already ended).
    const res2 = await ops.ContestOpsService.tick(new Date());
    expect(res2.ended).not.toContain(c.id);
  });

  it('tick() does NOT start a contest before its start time', async () => {
    if (!ready) { expect(true).toBe(true); return; }
    const c = await mkContest({ status: 'upcoming', scheduledStartAt: new Date(Date.now() + 3600_000) });
    const res = await ops.ContestOpsService.tick(new Date());
    expect(res.started).not.toContain(c.id);
    expect((await prisma.contest.findUnique({ where: { id: c.id }, select: { status: true } }))?.status).toBe('upcoming');
  });

  it('finalize() recomputes standings, sets finalized, and is idempotent', async () => {
    if (!ready) { expect(true).toBe(true); return; }
    const c = await mkContest({ status: 'ended', startedAt: new Date(Date.now() - 3600_000), scoring: 'acm' });
    const problem = await prisma.contestProblem.create({ data: { contestId: c.id, title: 'P', points: 100, order: 0 }, select: { id: true } });
    const player = await prisma.user.create({ data: { handle: `p_${Math.random().toString(36).slice(2, 9)}` }, select: { id: true } });
    USER_IDS.push(player.id);
    await prisma.contestRegistration.create({ data: { contestId: c.id, userId: player.id } });
    await prisma.submission.create({
      data: { contestId: c.id, contestProblemId: problem.id, userId: player.id, language: 'python', sourceCode: 'x', submissionNumber: 1, status: 'accepted', testsPassed: 1, testsTotal: 1, score: 100, createdAt: new Date(Date.now() - 1800_000) },
    });

    const r1 = await ops.ContestOpsService.finalize(c.id);
    expect(r1.finalized).toBe(true);
    expect(r1.participants).toBe(1);
    const after = await prisma.contest.findUnique({ where: { id: c.id }, select: { status: true, finalizedAt: true } });
    expect(after?.status).toBe('finalized');
    expect(after?.finalizedAt).toBeTruthy();
    const standing = await prisma.contestStanding.findUnique({ where: { contestId_userId: { contestId: c.id, userId: player.id } }, select: { solvedCount: true } });
    expect(standing?.solvedCount).toBe(1);

    // Idempotent: second finalize is a no-op.
    const r2 = await ops.ContestOpsService.finalize(c.id);
    expect(r2.finalized).toBe(true);
    expect(r2.participants).toBe(0);
  });

  it('finalize() applies rating + coins, writes results, and never double-pays', async () => {
    if (!ready) { expect(true).toBe(true); return; }
    const c = await mkContest({ status: 'ended', startedAt: new Date(Date.now() - 3600_000), scoring: 'acm', ratingEligible: true, coinReward: 100 });
    const problem = await prisma.contestProblem.create({ data: { contestId: c.id, title: 'P', points: 100, order: 0 }, select: { id: true } });

    // p1 solves (rank 1), p2 registers but solves nothing (rank 2). Both start at 1500 coins 0.
    const p1 = await prisma.user.create({ data: { handle: `w_${Math.random().toString(36).slice(2, 9)}` }, select: { id: true, rating: true, coins: true } });
    const p2 = await prisma.user.create({ data: { handle: `x_${Math.random().toString(36).slice(2, 9)}` }, select: { id: true, rating: true, coins: true } });
    USER_IDS.push(p1.id, p2.id);
    await prisma.contestRegistration.createMany({ data: [{ contestId: c.id, userId: p1.id }, { contestId: c.id, userId: p2.id }] });
    await prisma.submission.create({ data: { contestId: c.id, contestProblemId: problem.id, userId: p1.id, language: 'python', sourceCode: 'x', submissionNumber: 1, status: 'accepted', testsPassed: 1, testsTotal: 1, score: 100, createdAt: new Date(Date.now() - 1800_000) } });

    const r = await ops.ContestOpsService.finalize(c.id);
    expect(r.finalized).toBe(true);
    expect(r.participants).toBe(2);

    const results = await prisma.contestResult.findMany({ where: { contestId: c.id }, orderBy: { rank: 'asc' }, select: { userId: true, rank: true, ratingChange: true, coinsEarned: true, newRating: true } });
    expect(results).toHaveLength(2);
    const winner = results.find((x) => x.userId === p1.id)!;
    const loser = results.find((x) => x.userId === p2.id)!;
    expect(winner.rank).toBe(1);
    expect(winner.ratingChange!).toBeGreaterThan(0);
    expect(loser.ratingChange!).toBeLessThan(0);
    expect(winner.coinsEarned).toBe(100 + 5); // prize + participation
    expect(loser.coinsEarned).toBe(0); // solved nothing

    // User rows updated.
    const u1 = await prisma.user.findUnique({ where: { id: p1.id }, select: { rating: true, maxRating: true, coins: true, contestsPlayed: true } });
    expect(u1!.rating).toBe(winner.newRating);
    expect(u1!.coins).toBe(105);
    expect(u1!.contestsPlayed).toBe(1);
    // RatingHistory recorded.
    expect(await prisma.ratingHistory.count({ where: { contestId: c.id } })).toBe(2);

    // Idempotency: re-finalize must NOT double coins / rating / contestsPlayed.
    await ops.ContestOpsService.finalize(c.id);
    const u1b = await prisma.user.findUnique({ where: { id: p1.id }, select: { coins: true, contestsPlayed: true } });
    expect(u1b!.coins).toBe(105);
    expect(u1b!.contestsPlayed).toBe(1);
    expect(await prisma.ratingHistory.count({ where: { contestId: c.id } })).toBe(2);
  });
});
