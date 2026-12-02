/*
 * 1v1 match finalize (rating + coins + idempotency) against local Postgres.
 * Self-skips without a DB. Realtime emits are no-ops (no socket server).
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
let svc: typeof import('../arena-match.service');
const ARENA_IDS: string[] = [];
const USER_IDS: string[] = [];
const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL || 'postgresql://overlay:overlay@localhost:5432/overlay';

beforeAll(async () => {
  if (!(await tcpReachable())) return;
  ready = true;
  process.env.DATABASE_URL = TEST_DATABASE_URL;
  prisma = (await import('../../../lib/prisma')).default;
  svc = await import('../arena-match.service');
});

afterAll(async () => {
  if (!ready) return;
  for (const id of ARENA_IDS) await prisma.arena.delete({ where: { id } }).catch(() => {});
  for (const id of USER_IDS) await prisma.user.delete({ where: { id } }).catch(() => {});
});

async function mkUser() {
  const u = await prisma.user.create({ data: { handle: `m_${Math.random().toString(36).slice(2, 9)}` }, select: { id: true, rating: true, coins: true } });
  USER_IDS.push(u.id);
  return u;
}

describe('ArenaMatchService.finalizeMatch', () => {
  it('awards the winner rating + coins, and never double-pays on re-finalize', async () => {
    if (!ready) { expect(true).toBe(true); return; }
    const a = await mkUser();
    const b = await mkUser();

    const arena = await svc.ArenaMatchService.createMatch({ userId: a.id }, { userId: b.id });
    ARENA_IDS.push(arena.id);
    // a solved the shared problem, b did not.
    await prisma.arenaMember.update({ where: { arenaId_userId: { arenaId: arena.id, userId: a.id } }, data: { solved: 1, score: 100 } });

    const r = await svc.ArenaMatchService.finalizeMatch(arena.id);
    expect(r.finalized).toBe(true);
    expect(r.draw).toBe(false);
    expect(r.winnerId).toBe(a.id);

    const ua = await prisma.user.findUnique({ where: { id: a.id }, select: { rating: true, coins: true } });
    const ub = await prisma.user.findUnique({ where: { id: b.id }, select: { rating: true, coins: true } });
    expect(ua!.rating).toBeGreaterThan(1500); // winner up
    expect(ub!.rating).toBeLessThan(1500); // loser down
    expect(ua!.coins).toBe(svc.ARENA_WIN_COINS + 5); // win + participation
    expect(ub!.coins).toBe(0); // solved nothing
    expect(await prisma.ratingHistory.count({ where: { userId: { in: [a.id, b.id] }, contestId: null } })).toBeGreaterThanOrEqual(2);

    const arenaRow = await prisma.arena.findUnique({ where: { id: arena.id }, select: { status: true } });
    expect(arenaRow!.status).toBe('ended');

    // Idempotent re-finalize: no double coins/rating.
    const r2 = await svc.ArenaMatchService.finalizeMatch(arena.id);
    expect(r2.already).toBe(true);
    const ua2 = await prisma.user.findUnique({ where: { id: a.id }, select: { rating: true, coins: true } });
    expect(ua2!.rating).toBe(ua!.rating);
    expect(ua2!.coins).toBe(ua!.coins);
  });

  it('a draw (neither solved) applies ~no rating change', async () => {
    if (!ready) { expect(true).toBe(true); return; }
    const a = await mkUser();
    const b = await mkUser();
    const arena = await svc.ArenaMatchService.createMatch({ userId: a.id }, { userId: b.id });
    ARENA_IDS.push(arena.id);
    const r = await svc.ArenaMatchService.finalizeMatch(arena.id);
    expect(r.draw).toBe(true);
    expect(r.winnerId).toBeNull();
    const ua = await prisma.user.findUnique({ where: { id: a.id }, select: { rating: true, coins: true } });
    expect(Math.abs(ua!.rating - 1500)).toBeLessThanOrEqual(1); // draw between equals ≈ 0
    expect(ua!.coins).toBe(0); // no solve
  });
});
