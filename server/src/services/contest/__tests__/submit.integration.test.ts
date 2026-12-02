/*
 * End-to-end submit flow against the local Postgres (self-skips when the DB is
 * unreachable, e.g. CI). Validates: register → submit → judge → verdict →
 * standings, hidden-test protection, and ACM penalty on a wrong attempt.
 *
 * JudgeService is mocked so the test is deterministic and needs no judge backend.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import net from 'net';
import type { PrismaClient } from '@prisma/client';

const judgeMock = vi.fn();
vi.mock('../../judge.service', () => ({
  JudgeService: { run: (...a: unknown[]) => judgeMock(...a), configured: () => true },
}));
// Mock the queue so submit() enqueues without touching a real BullMQ/Redis worker;
// the test drives SubmissionProcessor.process() explicitly (simulating the worker).
vi.mock('../../../jobs/contest-queue', () => ({
  enqueueJudge: vi.fn().mockResolvedValue('job-1'),
  enqueueFinalize: vi.fn().mockResolvedValue('job-2'),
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
let svc: typeof import('../official-contest.service');
const CONTEST_IDS: string[] = [];
const USER_IDS: string[] = [];

const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL || 'postgresql://overlay:overlay@localhost:5432/overlay';

beforeAll(async () => {
  if (!(await tcpReachable())) return;
  ready = true;
  process.env.DATABASE_URL = TEST_DATABASE_URL; // must win before prisma is imported
  prisma = (await import('../../../lib/prisma')).default;
  svc = await import('../official-contest.service');
});

afterAll(async () => {
  if (!ready) return;
  for (const id of CONTEST_IDS) await prisma.contest.delete({ where: { id } }).catch(() => {});
  for (const id of USER_IDS) await prisma.user.delete({ where: { id } }).catch(() => {});
});

async function mkUser(role: string) {
  const u = await prisma.user.create({
    data: { handle: `t_${Math.random().toString(36).slice(2, 10)}`, role: role as never },
    select: { id: true },
  });
  USER_IDS.push(u.id);
  return u.id;
}

describe.runIf(true)('official contest submit flow', () => {
  it('register → wrong → accepted, with penalty and hidden tests hidden', async () => {
    if (!ready) { expect(true).toBe(true); return; } // skipped: no DB

    const creator = await mkUser('contest_creator');
    const player = await mkUser('user');

    const contest = await svc.OfficialContestService.createOfficial(creator, {
      name: 'IT Contest',
      scoring: 'acm',
      penaltyMinutes: 20,
      durationMin: 180,
      problems: [{
        title: 'Echo',
        points: 100,
        sampleTests: [{ input: '1', output: '1' }],
        hiddenTests: [{ input: '2', output: '2' }, { input: '3', output: '3' }],
      }],
    });
    CONTEST_IDS.push(contest.id);

    // Registration window open (contest starts in 2 min) → player registers.
    await prisma.contest.update({
      where: { id: contest.id },
      data: { status: 'registration_open', scheduledStartAt: new Date(Date.now() + 120000) },
    });
    await svc.OfficialContestService.register(player, contest.id);

    // Now the contest goes live (Phase 4 automates this transition).
    await prisma.contest.update({ where: { id: contest.id }, data: { status: 'live', startedAt: new Date(Date.now() - 60000) } });

    const problems = await svc.OfficialContestService.listProblems(player, contest.id);
    expect(problems).toHaveLength(1);
    // Hidden tests must never be exposed.
    expect(JSON.stringify(problems)).not.toContain('hiddenTests');
    expect((problems[0] as { sampleTests: unknown[] }).sampleTests).toHaveLength(1);
    const pid = problems[0].id;

    const proc = await import('../submission-processor');

    // Submit is now async: it returns `queued`, then the worker (here: the
    // processor, driven explicitly) judges and updates standings.
    const wrong = await svc.OfficialContestService.submit(player, contest.id, pid, 'python', 'print(1)');
    expect(wrong.status).toBe('queued');
    // Wrong submission: 1 of 3 tests passes.
    judgeMock.mockResolvedValueOnce({ cases: [{ pass: true }, { pass: false, got: 'x' }, { pass: false, got: 'y' }] });
    const wres = await proc.SubmissionProcessor.process(wrong.submissionId);
    expect(wres.status).toBe('wrong_answer');
    const wrongRow = await prisma.submission.findUnique({ where: { id: wrong.submissionId }, select: { testsPassed: true, testsTotal: true } });
    expect(wrongRow).toMatchObject({ testsPassed: 1, testsTotal: 3 });

    // Idempotency: re-processing an already-judged submission is a no-op.
    const again = await proc.SubmissionProcessor.process(wrong.submissionId);
    expect(again.skipped).toBe(true);

    // Accepted submission: all 3 pass.
    const ok = await svc.OfficialContestService.submit(player, contest.id, pid, 'python', 'print(input())');
    expect(ok.submissionNumber).toBe(2);
    judgeMock.mockResolvedValueOnce({ cases: [{ pass: true }, { pass: true }, { pass: true }] });
    const okres = await proc.SubmissionProcessor.process(ok.submissionId);
    expect(okres.status).toBe('accepted');

    const standings = await svc.OfficialContestService.standings(contest.id);
    expect(standings).toHaveLength(1);
    expect(standings[0].solved).toBe(1);
    expect(standings[0].rank).toBe(1);
    // ACM penalty = minutes-to-AC + 1 wrong × 20. Contest started ~1 min ago, so ≥ 20.
    expect(standings[0].penalty).toBeGreaterThanOrEqual(20);
  });

  it('rejects submission when the contest is not live (server clock)', async () => {
    if (!ready) { expect(true).toBe(true); return; }
    const creator = await mkUser('contest_creator');
    const player = await mkUser('user');
    const contest = await svc.OfficialContestService.createOfficial(creator, {
      name: 'Ended Contest', durationMin: 60,
      problems: [{ title: 'P', points: 100, hiddenTests: [{ input: '1', output: '1' }] }],
    });
    CONTEST_IDS.push(contest.id);
    // Ended an hour ago.
    await prisma.contest.update({ where: { id: contest.id }, data: { status: 'live', startedAt: new Date(Date.now() - 2 * 3600_000) } });
    await prisma.contestRegistration.create({ data: { contestId: contest.id, userId: player } });
    const probs = await svc.OfficialContestService.listProblems(player, contest.id);
    await expect(
      svc.OfficialContestService.submit(player, contest.id, probs[0].id, 'python', 'x'),
    ).rejects.toThrow(/not accepting submissions/);
  });

  it('blocks official-contest creation without an authoring role', async () => {
    if (!ready) { expect(true).toBe(true); return; }
    const plain = await mkUser('user');
    await expect(
      svc.OfficialContestService.createOfficial(plain, { name: 'Nope', problems: [] }),
    ).rejects.toThrow(/permission/);
  });
});
