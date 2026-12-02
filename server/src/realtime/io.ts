import { Server as HttpServer } from 'http';
import { Server, Socket } from 'socket.io';
import { verifyToken } from '../utils/jwt';
import { env } from '../config/env';
import prisma from '../lib/prisma';
import { redis } from '../lib/redis';
import { encryptMessage } from '../lib/messageCrypto';
import logger from '../lib/logger';
import { AiService } from '../services/ai.service';
import { AntiCheatService } from '../services/anticheat.service';
import { ArenaService } from '../services/arena.service';
import { ArenaMatchService } from '../services/arena/arena-match.service';
import { ContestLeaderboardService } from '../services/contest/contest-leaderboard.service';

/*
 * Realtime CodeContest rooms — Socket.IO on the same HTTP server as the API.
 * Rooms are keyed by contest id; membership is verified against ContestParticipant.
 * Handles: presence (online/offline), live chat (with the full-code guard),
 * and live leaderboard (scores persist to ContestParticipant and broadcast).
 * Single-instance in-memory presence; add @socket.io/redis-adapter to scale out.
 */

type UserLite = { id: string; handle: string; displayName: string | null; avatarUrl: string | null };

// contestId -> userId -> { user, socketIds }
const presence = new Map<string, Map<string, { user: UserLite; sockets: Set<string> }>>();

// Global online presence across ALL sockets (any page) -> userId -> open socket count.
// Powers the admin "live users" panel via a periodic lastSeenAt heartbeat to the DB.
const globalOnline = new Map<string, number>();

function markSeen(userId: string): void {
  prisma.user.update({ where: { id: userId }, data: { lastSeenAt: new Date() } }).catch(() => {});
}

function roomKey(contestId: string) {
  return `contest:${contestId}`;
}

// studyroom presence: roomId -> userId -> { user, sockets }
const roomPresence = new Map<string, Map<string, { user: UserLite; sockets: Set<string> }>>();

function studyRoomKey(roomId: string) {
  return `studyroom:${roomId}`;
}

function onlineStudyRoomUserIds(roomId: string): string[] {
  return [...(roomPresence.get(roomId)?.keys() ?? [])];
}

async function socketRateLimit(userId: string, key: string, max: number, windowSec: number): Promise<boolean> {
  const k = `rl:${key}:${userId}`;
  const count = await redis.incr(k);
  if (count === 1) await redis.expire(k, windowSec);
  return count > max; // true = rate-limited
}

function onlineUserIds(contestId: string): string[] {
  return [...(presence.get(contestId)?.keys() ?? [])];
}

async function leaderboard(contestId: string) {
  const rows = await prisma.contestParticipant.findMany({
    where: { contestId },
    orderBy: [{ score: 'desc' }, { solved: 'desc' }],
    select: { score: true, solved: true, user: { select: { id: true, handle: true, displayName: true, avatarUrl: true } } },
  });
  return rows.map((r) => ({ ...r.user, score: r.score, solved: r.solved }));
}

// ── Flash Arenas realtime (Phase 2) ─────────────────────────────────────────
// Parallel presence + board keyed by arena id (channel `arena:{id}`), kept fully
// separate from the contest presence above so the two features never interfere.
// arenaId -> userId -> { user, socketIds }
const arenaPresence = new Map<string, Map<string, { user: UserLite; sockets: Set<string> }>>();

function arenaRoomKey(arenaId: string) {
  return `arena:${arenaId}`;
}

function onlineArenaUserIds(arenaId: string): string[] {
  return [...(arenaPresence.get(arenaId)?.keys() ?? [])];
}

async function arenaBoard(arenaId: string) {
  const rows = await prisma.arenaMember.findMany({
    where: { arenaId },
    orderBy: [{ score: 'desc' }, { solved: 'desc' }],
    select: { score: true, solved: true, user: { select: { id: true, handle: true, displayName: true, avatarUrl: true } } },
  });
  return rows.map((r) => ({ ...r.user, score: r.score, solved: r.solved }));
}

// Module-level handle so non-socket callers (e.g. the arena REST "report" endpoint
// the browser-extension overlay hits) can push updates into the arena's socket room.
let ioInstance: Server | null = null;
export function getIO(): Server | null {
  return ioInstance;
}

/** Recompute + broadcast an arena's live board to everyone in its room. */
export async function emitArenaBoard(arenaId: string): Promise<void> {
  if (!ioInstance) return;
  ioInstance.to(arenaRoomKey(arenaId)).emit('arena:board', await arenaBoard(arenaId));
}

/** Broadcast an ephemeral progress update into an arena's room. */
export function emitArenaProgress(arenaId: string, payload: Record<string, unknown>): void {
  ioInstance?.to(arenaRoomKey(arenaId)).emit('arena:progress', { ...payload, ts: Date.now() });
}

// Per-user room so non-room events (matchmaking) can reach a specific user
// across all their sockets. Every socket joins user:{id} on connect.
function userRoomKey(userId: string): string {
  return `user:${userId}`;
}

/** Emit an event to one user (all their connected sockets). */
export function emitToUser(userId: string, event: string, payload: Record<string, unknown>): void {
  ioInstance?.to(userRoomKey(userId)).emit(event, { ...payload, ts: Date.now() });
}

/** Emit an event to an arbitrary room (e.g. tournament:{id} for live bracket updates). */
export function emitToRoom(room: string, event: string, payload: unknown): void {
  ioInstance?.to(room).emit(event, payload);
}

/** Is this user connected on at least one socket right now? (presence/online dot) */
export function isUserOnline(userId: string): boolean {
  return (globalOnline.get(userId) ?? 0) > 0;
}

/** Match result for a 1v1 arena (no opponent source code — spec #21). */
export function emitArenaFinished(arenaId: string, payload: { winnerId: string | null; draw: boolean }): void {
  ioInstance?.to(arenaRoomKey(arenaId)).emit('arena:finished', { arenaId, ...payload, ts: Date.now() });
}

// ── Official-contest realtime (Phase 3) ─────────────────────────────────────
// Reuses the `contest:{id}` room. Standings broadcasts are coalesced to at most
// one per STANDINGS_THROTTLE_MS per contest so a burst of submissions can't flood
// thousands of clients (spec #39). The board is served from Redis (DB fallback).

const STANDINGS_THROTTLE_MS = 400;
const standingsPending = new Map<string, { timer: NodeJS.Timeout; again: boolean }>();

async function broadcastStandings(contestId: string): Promise<void> {
  if (!ioInstance) return;
  try {
    const board = await ContestLeaderboardService.getBoard(contestId);
    ioInstance.to(roomKey(contestId)).emit('standings:updated', { contestId, board, ts: Date.now() });
  } catch (err) {
    logger.warn({ err, contestId }, 'standings broadcast failed');
  }
}

/** Coalesced live-standings broadcast for an official contest. Safe to call per submission. */
export function emitContestStandings(contestId: string): void {
  if (!ioInstance) return;
  const existing = standingsPending.get(contestId);
  if (existing) {
    existing.again = true; // a broadcast is scheduled; mark that more changed
    return;
  }
  void broadcastStandings(contestId);
  const timer = setTimeout(() => {
    const state = standingsPending.get(contestId);
    standingsPending.delete(contestId);
    if (state?.again) emitContestStandings(contestId); // flush changes that arrived mid-window
  }, STANDINGS_THROTTLE_MS);
  standingsPending.set(contestId, { timer, again: false });
}

/** A judged submission's public outcome (no source code, no hidden-test detail). */
export function emitContestSubmission(
  contestId: string,
  payload: { userId: string; contestProblemId: string; status: string; accepted: boolean },
): void {
  ioInstance?.to(roomKey(contestId)).emit('submission:completed', { contestId, ...payload, ts: Date.now() });
}

/** First-blood / solve notification for the room. */
export function emitProblemSolved(
  contestId: string,
  payload: { userId: string; contestProblemId: string; user?: UserLite },
): void {
  ioInstance?.to(roomKey(contestId)).emit('problem:solved', { contestId, ...payload, ts: Date.now() });
}

/** Contest lifecycle signal (contest:started | contest:ending | contest:ended). Used by Phase 4 workers. */
export function emitContestLifecycle(contestId: string, event: 'started' | 'ending' | 'ended', payload: Record<string, unknown> = {}): void {
  ioInstance?.to(roomKey(contestId)).emit(`contest:${event}`, { contestId, ...payload, ts: Date.now() });
}

/** Redis fixed-window guard for socket events. Fails OPEN so a cache hiccup never blocks play. */
async function socketRateAllow(userId: string, action: string, windowSec: number, max: number): Promise<boolean> {
  try {
    const key = `rl:sock:${action}:${userId}`;
    const n = await redis.incr(key);
    if (n === 1) await redis.expire(key, windowSec);
    return n <= max;
  } catch {
    return true;
  }
}

/** Read the JWT from the socket handshake (auth token or cv_access cookie). */
function tokenFromHandshake(socket: Socket): string | null {
  const auth = (socket.handshake.auth as { token?: string })?.token;
  if (auth) return auth;
  const cookie = socket.handshake.headers.cookie || '';
  const m = cookie.match(/(?:^|;\s*)cv_access=([^;]+)/);
  return m ? decodeURIComponent(m[1]) : null;
}

export function initRealtime(server: HttpServer): Server {
  const origins = (env.CORS_ORIGIN || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const io = new Server(server, {
    cors: { origin: origins.length ? origins : true, credentials: true },
  });
  ioInstance = io;

  // (live-users heartbeat is registered once near the end of this function)

  // Authenticate every socket from its JWT.
  io.use(async (socket, next) => {
    try {
      const token = tokenFromHandshake(socket);
      if (!token) return next(new Error('unauthorized'));
      const { userId } = verifyToken(token);
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, handle: true, displayName: true, avatarUrl: true },
      });
      if (!user) return next(new Error('unauthorized'));
      (socket.data as { user: UserLite }).user = user;
      next();
    } catch {
      next(new Error('unauthorized'));
    }
  });

  io.on('connection', (socket) => {
    const user = (socket.data as { user: UserLite }).user;

    // Track global presence for the admin live-users view.
    globalOnline.set(user.id, (globalOnline.get(user.id) ?? 0) + 1);
    markSeen(user.id);
    // Per-user room for targeted events (e.g. matchmaking "arena:matched").
    socket.join(userRoomKey(user.id));
    let joined: string | null = null;
    const joinedStudyRooms = new Set<string>();
    let joinedArena: string | null = null;

    socket.on('room:join', async (contestId: string, ack?: (res: unknown) => void) => {
      try {
        if (typeof contestId !== 'string') return;
        // Must be a participant (owner is auto-added on create).
        const member = await prisma.contestParticipant.findUnique({
          where: { contestId_userId: { contestId, userId: user.id } },
          select: { id: true },
        });
        if (!member) { ack?.({ error: 'Join the contest first (use the code).' }); return; }

        joined = contestId;
        socket.join(roomKey(contestId));
        let room = presence.get(contestId);
        if (!room) { room = new Map(); presence.set(contestId, room); }
        let entry = room.get(user.id);
        if (!entry) { entry = { user, sockets: new Set() }; room.set(user.id, entry); }
        entry.sockets.add(socket.id);

        io.to(roomKey(contestId)).emit('room:presence', onlineUserIds(contestId));
        ack?.({ ok: true, leaderboard: await leaderboard(contestId), online: onlineUserIds(contestId) });
        socket.to(roomKey(contestId)).emit('chat:message', {
          system: true, user, text: `${user.displayName || user.handle} joined`, ts: Date.now(),
        });
      } catch (err) {
        logger.warn({ err }, 'room:join failed');
      }
    });

    socket.on('chat:send', async (payload: { contestId: string; text: string }) => {
      const contestId = payload?.contestId;
      const text = String(payload?.text || '').slice(0, 1000);
      if (!contestId || !text.trim() || presence.get(contestId)?.get(user.id) == null) return;
      const verdict = await AiService.classifyMessage(text);
      if (verdict.blocked) { socket.emit('chat:blocked', { reason: verdict.reason }); return; }
      // Broadcast to OTHERS; the sender renders its own message locally.
      socket.to(roomKey(contestId)).emit('chat:message', { user, text, ts: Date.now() });
    });

    // A solve was accepted client-side; persist the score and broadcast the board.
    socket.on('score:solved', async (payload: { contestId: string; points?: number }) => {
      const contestId = payload?.contestId;
      if (!contestId || presence.get(contestId)?.get(user.id) == null) return;
      const points = Number.isFinite(payload?.points) ? Math.max(0, Math.min(1000, Math.floor(payload!.points!))) : 100;
      try {
        await prisma.contestParticipant.update({
          where: { contestId_userId: { contestId, userId: user.id } },
          data: { score: { increment: points }, solved: { increment: 1 } },
        });
        io.to(roomKey(contestId)).emit('room:leaderboard', await leaderboard(contestId));
      } catch (err) {
        logger.warn({ err }, 'score:solved failed');
      }
    });

    // --- Anti-Cheat Tracking ---
    socket.on('anticheat:focus_lost', async (payload: { contestId: string; metadata?: any }) => {
      const contestId = payload?.contestId;
      if (!contestId || presence.get(contestId)?.get(user.id) == null) return;
      
      try {
        const participant = await prisma.contestParticipant.findUnique({
          where: { contestId_userId: { contestId, userId: user.id } },
          select: { id: true }
        });
        if (!participant) return;

        await AntiCheatService.recordViolation(io, contestId, participant.id, 'focus_lost', payload.metadata || {});
      } catch (err) {
        logger.warn({ err }, 'anticheat:focus_lost failed');
      }
    });

    socket.on('anticheat:paste', async (payload: { contestId: string; metadata?: any }) => {
      const contestId = payload?.contestId;
      if (!contestId || presence.get(contestId)?.get(user.id) == null) return;
      
      try {
        const participant = await prisma.contestParticipant.findUnique({
          where: { contestId_userId: { contestId, userId: user.id } },
          select: { id: true }
        });
        if (!participant) return;

        await AntiCheatService.recordViolation(io, contestId, participant.id, 'paste', payload.metadata || {});
      } catch (err) {
        logger.warn({ err }, 'anticheat:paste failed');
      }
    });

    // --- Study Rooms ---
    socket.on('studyroom:join', async (roomId: string, ack?: (res: unknown) => void) => {
      try {
        if (typeof roomId !== 'string') return;
        const member = await prisma.studyRoomMember.findUnique({
          where: { roomId_userId: { roomId, userId: user.id } },
          select: { id: true },
        });
        if (!member) { ack?.({ error: 'Join the room first.' }); return; }

        joinedStudyRooms.add(roomId);
        socket.join(studyRoomKey(roomId));
        
        let room = roomPresence.get(roomId);
        if (!room) { room = new Map(); roomPresence.set(roomId, room); }
        let entry = room.get(user.id);
        if (!entry) { entry = { user, sockets: new Set() }; room.set(user.id, entry); }
        entry.sockets.add(socket.id);

        io.to(studyRoomKey(roomId)).emit('studyroom:presence', onlineStudyRoomUserIds(roomId));
        ack?.({ ok: true, online: onlineStudyRoomUserIds(roomId) });
      } catch (err) {
        logger.warn({ err }, 'studyroom:join failed');
      }
    });

    // ── Flash Arenas events (Phase 2) ──────────────────────────────────────
    // Join an arena's realtime channel (membership verified against ArenaMember).
    socket.on('arena:join', async (arenaId: string, ack?: (res: unknown) => void) => {
      try {
        if (typeof arenaId !== 'string') return;
        const member = await prisma.arenaMember.findUnique({
          where: { arenaId_userId: { arenaId, userId: user.id } },
          select: { id: true },
        });
        if (!member) { ack?.({ error: 'Join the arena first (use the code).' }); return; }

        joinedArena = arenaId;
        socket.join(arenaRoomKey(arenaId));
        let room = arenaPresence.get(arenaId);
        if (!room) { room = new Map(); arenaPresence.set(arenaId, room); }
        let entry = room.get(user.id);
        if (!entry) { entry = { user, sockets: new Set() }; room.set(user.id, entry); }
        entry.sockets.add(socket.id);
        io.to(arenaRoomKey(arenaId)).emit('arena:presence', onlineArenaUserIds(arenaId));
        ack?.({ ok: true, board: await arenaBoard(arenaId), online: onlineArenaUserIds(arenaId) });
      } catch (err) {
        logger.warn({ err }, 'arena:join failed');
      }
    });

    // Live test-case progress on a problem → broadcast to the rest of the arena.
    // Rate-limited so a busy platform page can't flood the room. Ephemeral (not persisted).
    socket.on('arena:progress', async (payload: { arenaId: string; problemId?: string; passed?: number; total?: number }) => {
      const arenaId = payload?.arenaId;
      if (!arenaId || arenaPresence.get(arenaId)?.get(user.id) == null) return;
      if (!(await socketRateAllow(user.id, 'arena-progress', 5, 10))) return; // ~2/sec
      const passed = Number.isFinite(payload?.passed) ? Math.max(0, Math.min(9999, Math.floor(payload!.passed!))) : 0;
      const total = Number.isFinite(payload?.total) ? Math.max(0, Math.min(9999, Math.floor(payload!.total!))) : 0;
      const problemId = typeof payload?.problemId === 'string' ? payload.problemId.slice(0, 64) : '';
      socket.to(arenaRoomKey(arenaId)).emit('arena:progress', {
        userId: user.id, handle: user.handle, problemId, passed, total, ts: Date.now(),
      });
    });

    // A solve was reported from a platform page (extension relay) → score it
    // SERVER-side via ArenaService.recordSolve when the slug is known: points
    // come from the arena's difficulty × time-decay table, solves are idempotent
    // per (member, problem), pre-solved slugs are flagged, submission code (when
    // relayed) runs the code-similarity anti-cheat, and only LIVE arenas score.
    // Legacy payloads without a slug keep the old clamped-points path.
    socket.on('arena:solved', async (payload: { arenaId: string; slug?: string; points?: number; code?: string }) => {
      const arenaId = payload?.arenaId;
      if (!arenaId || arenaPresence.get(arenaId)?.get(user.id) == null) return;
      try {
        const slug = typeof payload?.slug === 'string' ? payload.slug.trim().slice(0, 200) : '';
        if (slug) {
          const code = typeof payload?.code === 'string' ? payload.code.slice(0, 200_000) : undefined;
          io.to(arenaRoomKey(arenaId)).emit('arena:board', await ArenaService.recordSolve(user.id, arenaId, slug, code, io));
          // 1v1 flash arenas end on the first solve (idempotent no-op otherwise).
          void ArenaMatchService.finalizeMatch(arenaId).catch((err) => logger.warn({ err }, 'arena match finalize failed'));
          return;
        }
        // Legacy fallback (client-claimed): clamp hard, mirror contest score:solved.
        const points = Number.isFinite(payload?.points) ? Math.max(0, Math.min(1000, Math.floor(payload!.points!))) : 100;
        await prisma.arenaMember.update({
          where: { arenaId_userId: { arenaId, userId: user.id } },
          data: { score: { increment: points }, solved: { increment: 1 } },
        });
        io.to(arenaRoomKey(arenaId)).emit('arena:board', await arenaBoard(arenaId));
        void ArenaMatchService.finalizeMatch(arenaId).catch((err) => logger.warn({ err }, 'arena match finalize failed'));
      } catch (err) {
        logger.warn({ err }, 'arena:solved failed');
      }
    });

    socket.on('studyroom:leave', (roomId: string) => {
      if (typeof roomId !== 'string') return;
      socket.leave(studyRoomKey(roomId));
      joinedStudyRooms.delete(roomId);
      
      const room = roomPresence.get(roomId);
      const entry = room?.get(user.id);
      if (entry) {
        entry.sockets.delete(socket.id);
        if (entry.sockets.size === 0) room!.delete(user.id);
      }
      io.to(studyRoomKey(roomId)).emit('studyroom:presence', onlineStudyRoomUserIds(roomId));
    });

    socket.on('studyroom:chat', async (payload: { roomId: string; content: string; type?: string }, callback?: (msg: any) => void) => {
      try {
        const roomId = payload?.roomId;
        const content = String(payload?.content || '').trim().slice(0, 2000);
        if (!roomId || !content || roomPresence.get(roomId)?.get(user.id) == null) return;
        
        if (await socketRateLimit(user.id, 'studyroom:chat', 10, 10)) {
          socket.emit('studyroom:rate_limited', { reason: 'Slow down — max 10 messages per 10 seconds.' });
          return;
        }

        const type = payload?.type || 'text';
        // Store encrypted at rest; broadcast the plaintext to connected members.
        const created = await prisma.roomMessage.create({
          data: { roomId, senderId: user.id, content: encryptMessage(content), type },
          select: { id: true, type: true, createdAt: true, sender: { select: { id: true, handle: true, displayName: true, avatarUrl: true } } }
        });
        const msg = { ...created, content };

        if (callback) callback(msg);

        // Broadcast to OTHERS
        socket.to(studyRoomKey(roomId)).emit('studyroom:message', msg);
      } catch (err) {
        logger.warn({ err }, 'studyroom:chat failed');
      }
    });

    socket.on('studyroom:typing', async (payload: { roomId: string }) => {
      const roomId = payload?.roomId;
      if (!roomId || roomPresence.get(roomId)?.get(user.id) == null) return;
      
      if (await socketRateLimit(user.id, 'studyroom:typing', 3, 5)) return;

      socket.to(studyRoomKey(roomId)).emit('studyroom:typing', { userId: user.id });
    });

    // Toggle an emoji reaction on a message → broadcast the change to the room.
    socket.on('studyroom:react', async (payload: { roomId: string; messageId: string; emoji: string }) => {
      try {
        const roomId = payload?.roomId;
        const messageId = String(payload?.messageId || '');
        const emoji = String(payload?.emoji || '').slice(0, 8);
        if (!roomId || !messageId || !emoji || roomPresence.get(roomId)?.get(user.id) == null) return;
        if (await socketRateLimit(user.id, 'studyroom:react', 20, 10)) return;

        const existing = await prisma.roomReaction.findUnique({
          where: { messageId_userId_emoji: { messageId, userId: user.id, emoji } },
          select: { id: true },
        });
        let action: 'add' | 'remove';
        if (existing) {
          await prisma.roomReaction.delete({ where: { id: existing.id } });
          action = 'remove';
        } else {
          await prisma.roomReaction.create({ data: { messageId, userId: user.id, emoji } });
          action = 'add';
        }
        io.to(studyRoomKey(roomId)).emit('studyroom:reaction', { messageId, emoji, userId: user.id, action });
      } catch (err) {
        logger.warn({ err }, 'studyroom:react failed');
      }
    });

    socket.on('disconnect', () => {
      // Global presence: drop this socket; mark last-seen when the user's last tab closes.
      const remaining = (globalOnline.get(user.id) ?? 1) - 1;
      if (remaining <= 0) globalOnline.delete(user.id);
      else globalOnline.set(user.id, remaining);
      markSeen(user.id);

      if (joined) {
        const room = presence.get(joined);
        const entry = room?.get(user.id);
        if (entry) {
          entry.sockets.delete(socket.id);
          if (entry.sockets.size === 0) room!.delete(user.id);
        }
        io.to(roomKey(joined)).emit('room:presence', onlineUserIds(joined));
      }

      for (const roomId of joinedStudyRooms) {
        const room = roomPresence.get(roomId);
        const entry = room?.get(user.id);
        if (entry) {
          entry.sockets.delete(socket.id);
          if (entry.sockets.size === 0) room!.delete(user.id);
        }
        io.to(studyRoomKey(roomId)).emit('studyroom:presence', onlineStudyRoomUserIds(roomId));
      }

      if (joinedArena) {
        const room = arenaPresence.get(joinedArena);
        const entry = room?.get(user.id);
        if (entry) {
          entry.sockets.delete(socket.id);
          if (entry.sockets.size === 0) room!.delete(user.id);
        }
        io.to(arenaRoomKey(joinedArena)).emit('arena:presence', onlineArenaUserIds(joinedArena));
      }
    });
  });

  // Heartbeat: refresh lastSeenAt for everyone currently connected so the admin
  // "live users" view stays accurate for long-lived sessions (not just on connect).
  setInterval(() => {
    const ids = [...globalOnline.keys()];
    if (ids.length) {
      prisma.user.updateMany({ where: { id: { in: ids } }, data: { lastSeenAt: new Date() } }).catch(() => {});
    }
  }, 30_000);

  logger.info('⚡ Realtime (Socket.IO) ready');
  return io;
}
