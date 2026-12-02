/*
 * Redis-backed live leaderboard (self-skips when Redis is unreachable).
 * Exercises the cache path only: passing `user` to update() means no DB is
 * touched, so this isolates the Redis read/write + ranking.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import net from 'net';

function tcpReachable(host = '127.0.0.1', port = 6379, timeout = 400): Promise<boolean> {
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
let svc: typeof import('../contest-leaderboard.service');
const CID = `test-contest-${Math.random().toString(36).slice(2, 10)}`;
const at = (min: number) => new Date(Date.UTC(2026, 0, 1, 0, min, 0));
const u = (h: string) => ({ handle: h, displayName: h, avatarUrl: null });
const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL || 'postgresql://overlay:overlay@localhost:5432/overlay';

beforeAll(async () => {
  // Needs Redis (cache) and Postgres (empty-cache DB fallback path).
  const [redisUp, dbUp] = await Promise.all([tcpReachable('127.0.0.1', 6379), tcpReachable('127.0.0.1', 5432)]);
  if (!redisUp || !dbUp) return;
  process.env.DATABASE_URL = TEST_DATABASE_URL; // must win before the service imports prisma
  svc = await import('../contest-leaderboard.service');
  // The shared client is lazyConnect + no offline queue, so connect it before use
  // (in the app it's connected at server startup).
  const { redis } = await import('../../../lib/redis');
  if (redis.status !== 'ready' && redis.status !== 'connecting') await redis.connect().catch(() => {});
  if (redis.status !== 'ready') await new Promise<void>((res) => { redis.once('ready', () => res()); setTimeout(res, 2500); });
  ready = redis.status === 'ready';
});

afterAll(async () => {
  if (ready) await svc.ContestLeaderboardService.clear(CID);
});

describe('ContestLeaderboardService (Redis)', () => {
  it('ranks cached rows by score desc, penalty asc, lastAC asc', async () => {
    if (!ready) { expect(true).toBe(true); return; } // skipped: no Redis
    const L = svc.ContestLeaderboardService;
    await L.update(CID, 'u1', { score: 1, penalty: 50, solvedCount: 1, lastAcceptedAt: at(50), perProblem: {} }, u('u1'));
    await L.update(CID, 'u2', { score: 2, penalty: 200, solvedCount: 2, lastAcceptedAt: at(200), perProblem: {} }, u('u2'));
    await L.update(CID, 'u3', { score: 1, penalty: 30, solvedCount: 1, lastAcceptedAt: at(30), perProblem: {} }, u('u3'));

    const board = await L.getBoard(CID);
    expect(board.map((r) => r.userId)).toEqual(['u2', 'u3', 'u1']);
    expect(board.map((r) => r.rank)).toEqual([1, 2, 3]);
    expect(board[0].solved).toBe(2);
  });

  it('reflects an updated row without duplicating the participant', async () => {
    if (!ready) { expect(true).toBe(true); return; }
    const L = svc.ContestLeaderboardService;
    await L.update(CID, 'u1', { score: 3, penalty: 10, solvedCount: 3, lastAcceptedAt: at(10), perProblem: {} }, u('u1'));
    const board = await L.getBoard(CID);
    expect(board.filter((r) => r.userId === 'u1')).toHaveLength(1);
    expect(board[0].userId).toBe('u1'); // now top with score 3
    expect(board[0].solved).toBe(3);
  });

  it('clear() empties the cached board', async () => {
    if (!ready) { expect(true).toBe(true); return; }
    const L = svc.ContestLeaderboardService;
    await L.clear(CID);
    // With cache cleared and no DB standings for this synthetic id, board is empty.
    const board = await L.getBoard(CID);
    expect(board).toEqual([]);
  });
});
