/*
 * Phase 9 integration: per-contest AI-hint gating (aiConfig + maxHints, Redis)
 * and the admin anti-cheat suspicion review. DB-backed + real Redis for the cap;
 * AiService is mocked (no LLM). Self-skips without DB/Redis.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import net from 'net';
import type { PrismaClient } from '@prisma/client';

const leveledHint = vi.fn().mockResolvedValue('here is a nudge');
vi.mock('../../ai.service', () => ({ AiService: { leveledHint } }));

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
let hintSvc: typeof import('../contest-hint.service');
let AntiCheat: typeof import('../../anticheat.service').AntiCheatService;
const CONTEST_IDS: string[] = [];
const USER_IDS: string[] = [];
const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL || 'postgresql://overlay:overlay@localhost:5432/overlay';
let codeSeq = 300000;

beforeAll(async () => {
  const [db, r] = await Promise.all([tcpReachable('127.0.0.1', 5432), tcpReachable('127.0.0.1', 6379)]);
  if (!db || !r) return;
  process.env.DATABASE_URL = TEST_DATABASE_URL;
  prisma = (await import('../../../lib/prisma')).default;
  hintSvc = await import('../contest-hint.service');
  AntiCheat = (await import('../../anticheat.service')).AntiCheatService;
  const { redis } = await import('../../../lib/redis');
  if (redis.status !== 'ready' && redis.status !== 'connecting') await redis.connect().catch(() => {});
  if (redis.status !== 'ready') await new Promise<void>((res) => { redis.once('ready', () => res()); setTimeout(res, 2500); });
  ready = redis.status === 'ready';
});

afterAll(async () => {
  if (!ready) return;
  // ai_hint_logs has no FK cascade to contest (audit outlives the entity), so clear them explicitly.
  await prisma.aiHintLog.deleteMany({ where: { contestId: { in: CONTEST_IDS } } }).catch(() => {});
  for (const id of CONTEST_IDS) await prisma.contest.delete({ where: { id } }).catch(() => {});
  for (const id of USER_IDS) await prisma.user.delete({ where: { id } }).catch(() => {});
});

async function mkUser(role = 'user') {
  const u = await prisma.user.create({ data: { handle: `p9_${Math.random().toString(36).slice(2, 9)}`, role: role as never }, select: { id: true } });
  USER_IDS.push(u.id);
  return u.id;
}
async function mkContest(aiConfig: object) {
  const owner = await mkUser('contest_creator');
  const c = await prisma.contest.create({
    data: { ownerId: owner, kind: 'official', name: 'H', joinCode: String(codeSeq++), aiConfig, problems: { create: [{ title: 'P', order: 0 }] } },
    select: { id: true, problems: { select: { id: true } } },
  });
  CONTEST_IDS.push(c.id);
  return { contestId: c.id, problemId: c.problems[0].id };
}

describe('ContestHintService gating', () => {
  it('serves hints up to maxHints, then blocks', async () => {
    if (!ready) { expect(true).toBe(true); return; }
    const player = await mkUser();
    const { contestId, problemId } = await mkContest({ enabled: true, maxHints: 2, allowedLevels: [1, 2, 3, 4] });

    const h1 = await hintSvc.ContestHintService.hint(player, contestId, problemId, 1);
    expect(h1.hint).toBe('here is a nudge');
    expect(h1.hintsUsed).toBe(1);
    const h2 = await hintSvc.ContestHintService.hint(player, contestId, problemId, 2);
    expect(h2.hintsUsed).toBe(2);
    await expect(hintSvc.ContestHintService.hint(player, contestId, problemId, 3)).rejects.toThrow(/Hint limit reached/);
  });

  it('respects enabled:false and allowedLevels', async () => {
    if (!ready) { expect(true).toBe(true); return; }
    const player = await mkUser();
    const off = await mkContest({ enabled: false });
    await expect(hintSvc.ContestHintService.hint(player, off.contestId, off.problemId, 1)).rejects.toThrow(/disabled/);

    const limited = await mkContest({ enabled: true, allowedLevels: [1] });
    await expect(hintSvc.ContestHintService.hint(player, limited.contestId, limited.problemId, 3)).rejects.toThrow(/not allowed/);
    await expect(hintSvc.ContestHintService.hint(player, limited.contestId, limited.problemId, 1)).resolves.toHaveProperty('hint');
  });
});

describe('AntiCheatService.getContestSuspicion', () => {
  it('scores participants from their violations, most suspicious first', async () => {
    if (!ready) { expect(true).toBe(true); return; }
    const clean = await mkUser();
    const cheater = await mkUser();
    const { contestId } = await mkContest({ enabled: true });
    const pClean = await prisma.contestParticipant.create({ data: { contestId, userId: clean }, select: { id: true } });
    const pCheat = await prisma.contestParticipant.create({ data: { contestId, userId: cheater }, select: { id: true } });

    // cheater: several focus losses + a big paste.
    await prisma.contestViolation.createMany({
      data: [
        { contestId, participantId: pCheat.id, type: 'focus_lost', metadata: {} },
        { contestId, participantId: pCheat.id, type: 'focus_lost', metadata: {} },
        { contestId, participantId: pCheat.id, type: 'paste', metadata: { textLength: 3000 } },
      ],
    });

    const rows = await AntiCheat.getContestSuspicion(contestId);
    expect(rows).toHaveLength(2);
    expect(rows[0].score).toBeGreaterThan(rows[1].score); // sorted desc
    const cheatRow = rows.find((r) => r.signals.pasteMaxChars === 3000)!;
    expect(cheatRow.tier).not.toBe('NORMAL');
    expect(cheatRow.evidence.length).toBe(3);
    const cleanRow = rows.find((r) => r.score === 0)!;
    expect(cleanRow.tier).toBe('NORMAL');
  });

  it('flags an impossibly-fast accepted solve as a timing signal', async () => {
    if (!ready) { expect(true).toBe(true); return; }
    const speedy = await mkUser();
    const start = new Date(Date.now() - 60_000);
    const owner = await mkUser('contest_creator');
    const c = await prisma.contest.create({
      data: { ownerId: owner, kind: 'official', name: 'Fast', joinCode: String(codeSeq++), status: 'live', startedAt: start, problems: { create: [{ title: 'P', difficulty: 'med', order: 0 }] } },
      select: { id: true, problems: { select: { id: true } } },
    });
    CONTEST_IDS.push(c.id);
    await prisma.contestParticipant.create({ data: { contestId: c.id, userId: speedy } });
    // Accepted 8s after start — well under the 45s med threshold.
    await prisma.submission.create({
      data: { contestId: c.id, contestProblemId: c.problems[0].id, userId: speedy, language: 'py', sourceCode: 'x', submissionNumber: 1, status: 'accepted', duringContest: true, createdAt: new Date(start.getTime() + 8000) },
    });

    const rows = await AntiCheat.getContestSuspicion(c.id);
    const row = rows.find((r) => r.user)!;
    // One sub-threshold solve is recorded as a timing signal (a single one is a
    // fluke → NORMAL; a pattern of them compounds toward SUSPICIOUS).
    expect(row.signals.fastSolves).toBe(1);
    expect(row.breakdown.fastSolve).toBe(20);
    expect(row.score).toBe(20);
  });
});

describe('anti-cheat admin actions', () => {
  it('disqualify removes the participant from standings + audits; clear restores', async () => {
    if (!ready) { expect(true).toBe(true); return; }
    const admin = await mkUser('admin');
    const player = await mkUser();
    const { contestId } = await mkContest({ enabled: true });
    await prisma.contestRegistration.create({ data: { contestId, userId: player } });
    await prisma.contestStanding.create({ data: { contestId, userId: player, score: 3, solvedCount: 1 } });

    await AntiCheat.actOnParticipant(admin, contestId, player, 'disqualify', 'copied code');
    const reg = await prisma.contestRegistration.findUnique({ where: { contestId_userId: { contestId, userId: player } }, select: { status: true } });
    expect(reg?.status).toBe('disqualified');
    expect(await prisma.contestStanding.count({ where: { contestId, userId: player } })).toBe(0); // dropped from board
    const audit = await prisma.auditLog.findFirst({ where: { targetId: player, action: 'admin' }, orderBy: { createdAt: 'desc' } });
    expect((audit?.metadata as { antiCheatAction?: string })?.antiCheatAction).toBe('disqualify');

    await AntiCheat.actOnParticipant(admin, contestId, player, 'clear');
    const reg2 = await prisma.contestRegistration.findUnique({ where: { contestId_userId: { contestId, userId: player } }, select: { status: true } });
    expect(reg2?.status).toBe('registered');
  });
});

describe('arena similarity review', () => {
  it('scores arena members from their flagged solves', async () => {
    if (!ready) { expect(true).toBe(true); return; }
    const owner = await mkUser();
    const other = await mkUser();
    const arena = await prisma.arena.create({
      data: { ownerId: owner, name: 'A', joinCode: String(codeSeq++), members: { create: [{ userId: owner }, { userId: other }] } },
      select: { id: true },
    });
    CONTEST_IDS.length; // (arena cleaned via user cascade)
    await prisma.arenaSolve.create({ data: { arenaId: arena.id, userId: other, slug: 'p', flagged: true, matchedSimilarity: 0.97 } });

    const rows = await AntiCheat.getArenaSuspicion(arena.id);
    const flagged = rows.find((r) => r.signals.similarityFlags > 0)!;
    expect(flagged.score).toBeGreaterThan(0);
    expect(flagged.tier).not.toBe('NORMAL');
    expect(flagged.evidence[0].similarity).toBeCloseTo(0.97);
    await prisma.arena.delete({ where: { id: arena.id } }).catch(() => {});
  });
});

describe('hint audit log', () => {
  it('records an AiHintLog row per hint served', async () => {
    if (!ready) { expect(true).toBe(true); return; }
    const player = await mkUser();
    const { contestId, problemId } = await mkContest({ enabled: true, maxHints: 5 });
    await hintSvc.ContestHintService.hint(player, contestId, problemId, 2);
    await new Promise((r) => setTimeout(r, 120)); // the log write is fire-and-forget
    const logs = await prisma.aiHintLog.findMany({ where: { contestId, userId: player }, select: { level: true } });
    expect(logs.length).toBeGreaterThanOrEqual(1);
    expect(logs[0].level).toBe(2);
    await prisma.aiHintLog.deleteMany({ where: { contestId } });
  });
});
