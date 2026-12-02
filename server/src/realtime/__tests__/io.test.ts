import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Shared state for the hoisted socket.io mock factory.
const h = vi.hoisted(() => {
  return {
    // Broadcasts: { room, event, args } — room null means a direct socket.emit.
    emitted: [] as Array<{ room: string | null; event: string; args: unknown[] }>,
    // Event handlers registered by initRealtime's connection callback.
    socketHandlers: new Map<string, (...args: any[]) => void>(),
    // The single fake Server instance handed to initRealtime.
    server: null as any,
  };
});

vi.mock('socket.io', () => {
  class FakeServer {
    middleware: Array<(s: any, next: (err?: Error) => void) => void> = [];
    handlers: Record<string, (...args: any[]) => void> = {};
    constructor(_srv: unknown, _opts: unknown) {
      h.server = this;
    }
    use(fn: (s: any, next: (err?: Error) => void) => void) {
      this.middleware.push(fn);
      return this;
    }
    on(event: string, fn: (...args: any[]) => void) {
      if (event === 'connection') this.handlers.connection = fn;
      return this;
    }
    to(room: string) {
      return {
        emit: (event: string, ...args: unknown[]) => {
          h.emitted.push({ room, event, args });
        },
      };
    }
  }
  return { Server: FakeServer };
});

vi.mock('../../utils/jwt', () => ({ verifyToken: vi.fn(() => ({ userId: 'u1' })) }));

vi.mock('../../config/env', () => ({
  env: { CORS_ORIGIN: '', NODE_ENV: 'test', ANTICHEAT_SIMILARITY_THRESHOLD: 0.9 },
  isProd: false,
  isDev: false,
}));

vi.mock('../../lib/prisma', () => ({
  default: {
    user: { findUnique: vi.fn(), update: vi.fn().mockResolvedValue({}), updateMany: vi.fn() },
    contestParticipant: { findUnique: vi.fn(), update: vi.fn().mockResolvedValue({}), findMany: vi.fn() },
    arenaMember: { findUnique: vi.fn(), update: vi.fn().mockResolvedValue({}), findMany: vi.fn() },
    studyRoomMember: { findUnique: vi.fn() },
    contestViolation: { create: vi.fn(), count: vi.fn(), findMany: vi.fn() },
    roomMessage: { create: vi.fn() },
    roomReaction: { findUnique: vi.fn(), delete: vi.fn(), create: vi.fn() },
  },
}));

vi.mock('../../lib/redis', () => ({
  redis: { incr: vi.fn(async () => 1), expire: vi.fn(async () => 1) },
}));

vi.mock('../../lib/messageCrypto', () => ({ encryptMessage: (s: string) => s, decryptMessage: (s: string) => s }));

vi.mock('../../lib/logger', () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

vi.mock('../../services/ai.service', () => ({
  AiService: { classifyMessage: vi.fn(async () => ({ blocked: false })) },
}));

vi.mock('../../services/anticheat.service', () => ({
  AntiCheatService: { recordViolation: vi.fn() },
}));

vi.mock('../../services/arena.service', () => ({
  ArenaService: { recordSolve: vi.fn() },
}));

import { initRealtime, emitArenaBoard, emitArenaProgress } from '../io';
import { ArenaService } from '../../services/arena.service';
import prisma from '../../lib/prisma';
import { redis } from '../../lib/redis';

function makeSocket(id = 'sock-1') {
  const socket: any = {
    id,
    data: {},
    joined: new Set<string>(),
    handshake: { auth: { token: 'tok' }, headers: {} },
    join(room: string) {
      socket.joined.add(room);
    },
    to(room: string) {
      return {
        emit: (event: string, ...args: unknown[]) => {
          h.emitted.push({ room, event, args });
        },
      };
    },
    emit: (event: string, ...args: unknown[]) => {
      h.emitted.push({ room: null, event, args });
    },
  };
  socket.on = (event: string, fn: (...args: any[]) => void) => {
    h.socketHandlers.set(event, fn);
    return socket;
  };
  return socket;
}

/** Run auth middleware + connection handler so event handlers get registered. */
async function connect(id?: string) {
  const socket = makeSocket(id);
  await new Promise<void>((resolve, reject) => {
    h.server.middleware[0](socket, (err?: Error) => (err ? reject(err) : resolve()));
  });
  h.server.handlers.connection(socket);
  return socket;
}

beforeEach(() => {
  vi.useFakeTimers(); // intercepts the 30s lastSeen heartbeat setInterval
  vi.clearAllMocks();
  h.emitted.length = 0;
  h.socketHandlers.clear();
  h.server = null;
  initRealtime({} as any);
  vi.mocked(prisma.user.findUnique).mockResolvedValue({
    id: 'u1',
    handle: 'alice',
    displayName: 'Alice',
    avatarUrl: null,
  } as any);
});

afterEach(() => {
  vi.useRealTimers();
});

const USER = { id: 'u1', handle: 'alice', displayName: 'Alice', avatarUrl: null };

describe('realtime arena solve/progress consumer', () => {
  it('authenticates sockets from the JWT handshake', async () => {
    await expect(connect()).resolves.toBeDefined();
  });

  it('rejects unauthenticated handshakes', async () => {
    const socket = makeSocket();
    delete socket.handshake.auth.token;
    await expect(
      new Promise<void>((resolve, reject) => {
        h.server.middleware[0](socket, (err?: Error) => (err ? reject(err) : resolve()));
      }),
    ).rejects.toMatchObject({ message: 'unauthorized' });
  });

  it('scores arena:solved SERVER-side off the slug and broadcasts the board', async () => {
    await connect();
    vi.mocked(prisma.arenaMember.findUnique).mockResolvedValue({ id: 'am1' } as any);
    const board = [{ id: 'u1', handle: 'alice', score: 250, solved: 1 }];
    vi.mocked(ArenaService.recordSolve).mockResolvedValue(board as any);

    await h.socketHandlers.get('arena:join')!('a1', (res: any) => expect(res.ok).toBe(true));
    await h.socketHandlers.get('arena:solved')!({ arenaId: 'a1', slug: 'Two-Sum ', points: 9999 });

    // Server authority: points arg ignored entirely, slug trimmed + passed through
    // (code undefined when not relayed; the arena's own io goes last).
    expect(ArenaService.recordSolve).toHaveBeenCalledWith('u1', 'a1', 'Two-Sum', undefined, h.server);
    expect(prisma.arenaMember.update).not.toHaveBeenCalled();
    expect(h.emitted).toContainEqual({ room: 'arena:a1', event: 'arena:board', args: [board] });
  });

  it('falls back to clamped client points for legacy payloads without a slug', async () => {
    await connect();
    vi.mocked(prisma.arenaMember.findUnique).mockResolvedValue({ id: 'am1' } as any);
    vi.mocked(prisma.arenaMember.findMany).mockResolvedValue([
      { score: 1000, solved: 1, user: USER },
    ] as any);

    await h.socketHandlers.get('arena:join')!('a1', () => {});
    await h.socketHandlers.get('arena:solved')!({ arenaId: 'a1', points: 99_999 });

    expect(ArenaService.recordSolve).not.toHaveBeenCalled();
    expect(prisma.arenaMember.update).toHaveBeenCalledWith({
      where: { arenaId_userId: { arenaId: 'a1', userId: 'u1' } },
      data: { score: { increment: 1000 }, solved: { increment: 1 } }, // clamped to the 1000 cap
    });
    expect(h.emitted).toContainEqual({
      room: 'arena:a1',
      event: 'arena:board',
      args: [[{ ...USER, score: 1000, solved: 1 }]],
    });
  });

  it('ignores arena:solved from users who never joined the arena channel', async () => {
    await connect();
    // A fresh arena id no earlier test ever joined (presence is module-level).
    await h.socketHandlers.get('arena:solved')!({ arenaId: 'a-never-joined', slug: 'two-sum' });
    expect(ArenaService.recordSolve).not.toHaveBeenCalled();
    expect(h.emitted.filter((e) => e.event === 'arena:board')).toHaveLength(0);
  });

  it('relays ephemeral arena:progress to others with rate limiting', async () => {
    await connect();
    vi.mocked(prisma.arenaMember.findUnique).mockResolvedValue({ id: 'am1' } as any);
    await h.socketHandlers.get('arena:join')!('a1', () => {});

    vi.mocked(redis.incr).mockResolvedValueOnce(50); // over the window limit
    await h.socketHandlers.get('arena:progress')!({ arenaId: 'a1', problemId: 'p', passed: 3, total: 10 });
    expect(h.emitted.filter((e) => e.event === 'arena:progress')).toHaveLength(0);

    vi.mocked(redis.incr).mockResolvedValueOnce(1); // within limit
    await h.socketHandlers.get('arena:progress')!({ arenaId: 'a1', problemId: 'p', passed: 3, total: 10 });
    const relayed = h.emitted.find((e) => e.event === 'arena:progress');
    expect(relayed?.room).toBe('arena:a1');
    expect(relayed?.args[0]).toMatchObject({ userId: 'u1', handle: 'alice', problemId: 'p', passed: 3, total: 10 });
  });

  it('persists contest score:solved to ContestParticipant and broadcasts room:leaderboard', async () => {
    await connect();
    vi.mocked(prisma.contestParticipant.findUnique).mockResolvedValue({ id: 'cp1' } as any);
    vi.mocked(prisma.contestParticipant.findMany).mockResolvedValue([
      { score: 100, solved: 1, user: USER },
    ] as any);

    await h.socketHandlers.get('room:join')!('c1', (res: any) => expect(res.ok).toBe(true));
    await h.socketHandlers.get('score:solved')!({ contestId: 'c1', points: 100 });

    expect(prisma.contestParticipant.update).toHaveBeenCalledWith({
      where: { contestId_userId: { contestId: 'c1', userId: 'u1' } },
      data: { score: { increment: 100 }, solved: { increment: 1 } },
    });
    expect(h.emitted).toContainEqual({
      room: 'contest:c1',
      event: 'room:leaderboard',
      args: [[{ ...USER, score: 100, solved: 1 }]],
    });
  });

  it('exposes module-level broadcasters into the arena room after init', async () => {
    await connect();
    vi.mocked(prisma.arenaMember.findMany).mockResolvedValue([] as any);
    await emitArenaBoard('a2');
    emitArenaProgress('a2', { userId: 'u1', problemId: 'p', passed: 1, total: 2 });
    expect(h.emitted).toContainEqual({ room: 'arena:a2', event: 'arena:board', args: [[]] });
    expect(h.emitted.find((e) => e.event === 'arena:progress')?.args[0]).toMatchObject({ ts: expect.any(Number) });
  });
});
