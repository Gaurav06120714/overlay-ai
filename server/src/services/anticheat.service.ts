import prisma from '../lib/prisma';
import logger from '../lib/logger';
import { env } from '../config/env';
import { Server } from 'socket.io';
import {
  codeSimilarity,
  normalizeCode,
  normalizedCodeHash,
} from '../utils/codeSimilarity';
import { computeSuspicion } from './anticheat/suspicion';
import { recomputeStanding } from './contest/contest-standing';
import { ContestLeaderboardService } from './contest/contest-leaderboard.service';
import { emitToUser, emitContestStandings } from '../realtime/io';

/** Fallback when ANTICHEAT_SIMILARITY_THRESHOLD is unset/misconfigured. */
const DEFAULT_SIMILARITY_THRESHOLD = 0.9;

// A genuine accepted solve can't arrive faster than this (seconds from contest
// start) — below it, the problem was almost certainly leaked/pre-solved.
const FAST_SOLVE_SECONDS: Record<string, number> = { easy: 20, med: 45, hard: 90 };

/**
 * Server-authoritative contest anti-cheat.
 *
 * Signals (focus loss + significant paste) are combined into a single
 * escalating "suspicion" count per participant. The first signal is a
 * warning; each subsequent one applies an escalating score penalty that
 * the server writes to `ContestParticipant.score` and broadcasts to the
 * room. Clients cannot self-report scores around this — penalties are
 * only ever applied here.
 */
export class AntiCheatService {
  /** Warnings before penalties begin (the 1st combined signal is free). */
  private static readonly FREE_SIGNALS = 1;
  /** Base penalty; escalates with each penalised signal. */
  private static readonly PENALTY_BASE = 10;
  /** Cap so a single participant can't be driven arbitrarily negative. */
  private static readonly PENALTY_MAX = 50;
  /** Pastes shorter than this are noise (autocomplete, a variable name). */
  private static readonly PASTE_MIN_CHARS = 40;

  // ── Code similarity (arena solves) ──
  // One confirmed shared-source event is strong evidence on its own, so unlike
  // behavioral signals this is a FLAT penalty per (solver, source-solve) pair —
  // never escalated and never repeated for the same pair (matchedWithSolveId
  // doubles as the applied-marker).
  private static readonly SIMILARITY_PENALTY = 25;
  /** Submissions shorter than this are too small to judge plagiarism on. */
  private static readonly SIMILARITY_MIN_CHARS = 30;
  /** Hard cap on stored submission size (protects the row from abuse). */
  private static readonly CODE_MAX_CHARS = 200_000;
  /** Priors compared per solve — arenas have ≤8 members so this is generous. */
  private static readonly MAX_PRIOR_COMPARISONS = 50;

  /**
   * Compare a freshly recorded arena solve's code against prior solutions of
   * the same (arena, problem) from OTHER participants. On a match at or above
   * ANTICHEAT_SIMILARITY_THRESHOLD: mark the pair (idempotently), apply one
   * flat penalty clamped at 0, and broadcast `anticheat:penalty` with a
   * `reason` field to the arena room. The refreshed board itself is emitted by
   * the caller after this returns, so no leaderboard duplication here.
   */
  static async enforceCodeSimilarity(
    io: Server | null,
    params: { arenaId: string; solveId: string; userId: string; slug: string; code: string }
  ): Promise<{ flagged: boolean; similarity: number; matchedWithSolveId: string | null }> {
    const result = { flagged: false, similarity: 0, matchedWithSolveId: null as string | null };
    const code = String(params.code ?? '');
    if (code.trim().length < this.SIMILARITY_MIN_CHARS) return result;

    // 1. Persist the snapshot + normalized hash for future comparisons.
    const codeHash = normalizedCodeHash(normalizeCode(code));
    await prisma.arenaSolve.update({
      where: { id: params.solveId },
      data: { code: code.slice(0, this.CODE_MAX_CHARS), codeHash, codeLen: code.length },
    });

    // 2. Prior solutions for the same arena/problem from other participants.
    const priors = await prisma.arenaSolve.findMany({
      where: {
        arenaId: params.arenaId,
        slug: params.slug,
        userId: { not: params.userId },
        code: { not: null },
      },
      select: { id: true, userId: true, codeHash: true, code: true },
      orderBy: { createdAt: 'asc' },
      take: this.MAX_PRIOR_COMPARISONS,
    });
    if (!priors.length) return result;

    let best: { id: string; userId: string; similarity: number } | null = null;
    for (const p of priors) {
      const sim = p.codeHash === codeHash ? 1 : codeSimilarity(code, p.code as string);
      if (!best || sim > best.similarity) best = { id: p.id, userId: p.userId, similarity: sim };
      if (best.similarity >= 1) break;
    }

    const threshold =
      typeof env.ANTICHEAT_SIMILARITY_THRESHOLD === 'number'
        ? env.ANTICHEAT_SIMILARITY_THRESHOLD
        : DEFAULT_SIMILARITY_THRESHOLD;
    if (!best || best.similarity < threshold) return result;

    result.similarity = best.similarity;
    result.matchedWithSolveId = best.id;

    // 3. Claim the flag atomically — losing the race means another comparison
    //    already penalized this exact pair, keeping the penalty idempotent.
    const claimed = await prisma.arenaSolve.updateMany({
      where: { id: params.solveId, matchedWithSolveId: null },
      data: { matchedWithSolveId: best.id, matchedSimilarity: best.similarity },
    });
    if (claimed.count !== 1) return result;
    result.flagged = true;

    // 4. Flat penalty, clamped at 0 like every other anti-cheat deduction.
    const penalty = this.SIMILARITY_PENALTY;
    const member = await prisma.arenaMember.findUnique({
      where: { arenaId_userId: { arenaId: params.arenaId, userId: params.userId } },
      select: { score: true },
    });
    const newScore = Math.max(0, (member?.score ?? 0) - penalty);
    await prisma.arenaMember.update({
      where: { arenaId_userId: { arenaId: params.arenaId, userId: params.userId } },
      data: { score: newScore },
    });

    if (io && best.similarity >= threshold) {
      const users = await prisma.user.findMany({
        where: { id: { in: [params.userId, best.userId] } },
        select: { id: true, handle: true },
      });
      const handle = users.find((u) => u.id === params.userId)?.handle ?? 'player';
      const sourceHandle = users.find((u) => u.id === best!.userId)?.handle ?? 'another participant';
      io.to(`arena:${params.arenaId}`).emit('anticheat:penalty', {
        userId: params.userId,
        handle,
        type: 'code_similarity',
        reason: 'code_similarity',
        penalty,
        newScore,
        similarity: Number(best.similarity.toFixed(4)),
        matchedWithSolveId: best.id,
        message: `Score penalty applied: submission closely matches ${sourceHandle}'s solution.`,
      } as Record<string, unknown>);
      logger.warn(
        { arenaId: params.arenaId, userId: params.userId, matchedWith: best.id, similarity: best.similarity },
        'anti-cheat: code similarity flagged'
      );
    }
    return result;
  }

  /**
   * Record a violation and apply the server-authoritative penalty, if any.
   * `focus_lost` always counts. `paste` counts only when the pasted blob is
   * large enough to plausibly be a smuggled solution.
   */
  static async recordViolation(
    io: Server,
    contestId: string,
    participantId: string,
    type: 'focus_lost' | 'paste',
    metadata: any
  ) {
    try {
      const room = `contest:${contestId}`;
      const pasteChars = Number(metadata?.textLength) || 0;
      const significant = type === 'focus_lost' || pasteChars >= this.PASTE_MIN_CHARS;

      // 1. Persist every signal for later review, even non-significant pastes.
      const violation = await prisma.contestViolation.create({
        data: { contestId, participantId, type, metadata },
        include: { participant: { include: { user: true } } },
      });
      const handle = violation.participant.user.handle;

      if (!significant) {
        logger.info({ participantId, contestId, pasteChars }, 'anti-cheat: minor paste ignored');
        return violation;
      }

      // 2. Combine focus + significant paste into one escalating count.
      //    (Small pastes are excluded from the tally but still stored above.)
      const [focusCount, pasteRows] = await Promise.all([
        prisma.contestViolation.count({ where: { participantId, type: 'focus_lost' } }),
        prisma.contestViolation.findMany({
          where: { participantId, type: 'paste' },
          select: { metadata: true },
        }),
      ]);
      const significantPastes = pasteRows.filter(
        (r) => (Number((r.metadata as any)?.textLength) || 0) >= this.PASTE_MIN_CHARS
      ).length;
      const combined = focusCount + significantPastes;

      if (combined <= this.FREE_SIGNALS) {
        io.to(room).emit('anticheat:warning', {
          participantId,
          handle,
          type,
          message:
            type === 'paste'
              ? 'Large paste detected. Another violation will apply a score penalty.'
              : 'Focus loss detected. Another violation will apply a score penalty.',
        });
        return violation;
      }

      // 3. Escalating penalty: 2nd signal -10, 3rd -20, … capped at PENALTY_MAX.
      const penalty = Math.min(
        this.PENALTY_BASE * (combined - this.FREE_SIGNALS),
        this.PENALTY_MAX
      );

      // Clamp the score at 0 — penalties must never drive it negative.
      const current = await prisma.contestParticipant.findUnique({
        where: { id: participantId },
        select: { score: true },
      });
      const newScore = Math.max(0, (current?.score ?? 0) - penalty);
      await prisma.contestParticipant.update({
        where: { id: participantId },
        data: { score: newScore },
      });

      io.to(room).emit('anticheat:penalty', {
        participantId,
        handle,
        type,
        penalty,
        newScore,
        violations: combined,
        message: `Score penalty applied for repeated violations (${combined}).`,
      });

      // 4. Refresh the leaderboard so the deduction is visible immediately.
      const board = await prisma.contestParticipant.findMany({
        where: { contestId },
        orderBy: [{ score: 'desc' }, { solved: 'desc' }],
        select: {
          score: true,
          solved: true,
          user: { select: { id: true, handle: true, displayName: true, avatarUrl: true } },
        },
      });
      io.to(room).emit(
        'room:leaderboard',
        board.map((r) => ({ ...r.user, score: r.score, solved: r.solved }))
      );

      return violation;
    } catch (e: any) {
      logger.error(e, 'Failed to record anti-cheat violation');
      throw e;
    }
  }

  /**
   * Admin review (Phase 9): per-participant suspicion score + tier + the raw
   * evidence, sorted most-suspicious first. Never auto-bans — this is decision
   * support for a human (spec #18). Private to admins; never shown to players.
   */
  static async getContestSuspicion(contestId: string) {
    const now = new Date();
    const [contest, participants, violations, acceptedSubs, sessions] = await Promise.all([
      prisma.contest.findUnique({ where: { id: contestId }, select: { startedAt: true, scheduledStartAt: true } }),
      prisma.contestParticipant.findMany({
        where: { contestId },
        select: { id: true, userId: true, user: { select: { handle: true, displayName: true } } },
      }),
      prisma.contestViolation.findMany({
        where: { contestId },
        select: { participantId: true, type: true, metadata: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.submission.findMany({
        where: { contestId, status: 'accepted', duringContest: true },
        select: { userId: true, createdAt: true, problem: { select: { difficulty: true } } },
      }),
      prisma.authSession.findMany({
        where: { expiresAt: { gt: now }, revokedAt: null },
        select: { userId: true },
      }),
    ]);
    const contestStart = contest?.startedAt ?? contest?.scheduledStartAt ?? null;

    const byParticipant = new Map<string, typeof violations>();
    for (const v of violations) {
      if (!byParticipant.has(v.participantId)) byParticipant.set(v.participantId, []);
      byParticipant.get(v.participantId)!.push(v);
    }
    // Impossibly-fast accepted solves, per user (leaked / pre-solved).
    const fastByUser = new Map<string, number>();
    if (contestStart) {
      for (const s of acceptedSubs) {
        const secs = (s.createdAt.getTime() - contestStart.getTime()) / 1000;
        const threshold = FAST_SOLVE_SECONDS[s.problem.difficulty] ?? FAST_SOLVE_SECONDS.med;
        if (secs >= 0 && secs < threshold) {
          fastByUser.set(s.userId, (fastByUser.get(s.userId) ?? 0) + 1);
        }
      }
    }
    // Concurrent active sessions, per user.
    const sessionCount = new Map<string, number>();
    for (const se of sessions) sessionCount.set(se.userId, (sessionCount.get(se.userId) ?? 0) + 1);

    const rows = participants.map((p) => {
      const evid = byParticipant.get(p.id) ?? [];
      const pastes = evid.filter((e) => e.type === 'paste');
      const focusLost = evid.filter((e) => e.type === 'focus_lost').length;
      const pasteMaxChars = pastes.reduce((m, e) => {
        const len = Number((e.metadata as { textLength?: number })?.textLength ?? 0);
        return Math.max(m, isNaN(len) ? 0 : len);
      }, 0);
      const fastSolves = fastByUser.get(p.userId) ?? 0;
      const multiSessions = Math.max(0, (sessionCount.get(p.userId) ?? 0) - 1);
      const suspicion = computeSuspicion({ focusLost, pastes: pastes.length, pasteMaxChars, similarityFlags: 0, fastSolves, multiSessions });
      return {
        user: p.user,
        score: suspicion.score,
        tier: suspicion.tier,
        breakdown: suspicion.breakdown,
        signals: { focusLost, pastes: pastes.length, pasteMaxChars, fastSolves, multiSessions },
        evidence: evid.slice(0, 20).map((e) => ({ type: e.type, metadata: e.metadata, at: e.createdAt })),
      };
    });

    return rows.sort((a, b) => b.score - a.score);
  }

  /**
   * Arena/tournament suspicion review (Phase 9.1) — driven by the code-similarity
   * flags already recorded on ArenaSolve. Admin-only.
   */
  static async getArenaSuspicion(arenaId: string) {
    const [members, flagged] = await Promise.all([
      prisma.arenaMember.findMany({
        where: { arenaId },
        select: { userId: true, user: { select: { handle: true, displayName: true } } },
      }),
      prisma.arenaSolve.findMany({
        where: { arenaId, flagged: true },
        select: { userId: true, slug: true, matchedSimilarity: true, matchedWithSolveId: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    const byUser = new Map<string, typeof flagged>();
    for (const f of flagged) {
      if (!byUser.has(f.userId)) byUser.set(f.userId, []);
      byUser.get(f.userId)!.push(f);
    }

    return members
      .map((m) => {
        const evid = byUser.get(m.userId) ?? [];
        const suspicion = computeSuspicion({ focusLost: 0, pastes: 0, pasteMaxChars: 0, similarityFlags: evid.length, fastSolves: 0, multiSessions: 0 });
        return {
          user: m.user,
          score: suspicion.score,
          tier: suspicion.tier,
          signals: { similarityFlags: evid.length },
          evidence: evid.map((e) => ({ slug: e.slug, similarity: e.matchedSimilarity, at: e.createdAt })),
        };
      })
      .sort((a, b) => b.score - a.score);
  }

  /**
   * Admin action on a flagged contest participant (Phase 9.1): warn / disqualify
   * / clear. Never automated — an admin decides. Every action is audit-logged.
   */
  static async actOnParticipant(
    actorId: string,
    contestId: string,
    userId: string,
    action: 'warn' | 'disqualify' | 'clear',
    reason?: string,
  ): Promise<{ ok: true; action: string }> {
    const registration = await prisma.contestRegistration.findUnique({
      where: { contestId_userId: { contestId, userId } },
      select: { id: true },
    });
    if (!registration) throw new Error('Participant not found');

    if (action === 'warn') {
      emitToUser(userId, 'anticheat:warning', { contestId, reason: reason ?? 'Suspicious activity flagged by a moderator.' });
    } else if (action === 'disqualify') {
      await prisma.contestRegistration.update({ where: { id: registration.id }, data: { status: 'disqualified' } });
      // Drop them from standings (durable row + Redis board) so they leave the leaderboard.
      await prisma.contestStanding.deleteMany({ where: { contestId, userId } });
      await ContestLeaderboardService.removeParticipant(contestId, userId);
      emitToUser(userId, 'anticheat:disqualified', { contestId, reason });
      emitContestStandings(contestId);
    } else if (action === 'clear') {
      await prisma.contestRegistration.update({ where: { id: registration.id }, data: { status: 'registered' } });
      await recomputeStanding(userId, contestId); // rebuild their standing from submissions
      emitContestStandings(contestId);
    }

    await prisma.auditLog.create({
      data: {
        userId: actorId,
        action: 'admin',
        targetType: 'contest_participant',
        targetId: userId,
        metadata: { contestId, antiCheatAction: action, reason: reason ?? null },
      },
    });

    return { ok: true, action };
  }
}
