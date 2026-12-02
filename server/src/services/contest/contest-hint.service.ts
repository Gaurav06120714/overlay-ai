/*
 * Per-contest AI hint gating + usage tracking (Phase 9).
 *
 * Reads Contest.aiConfig ({ enabled, maxHints, allowedLevels }) and enforces it
 * server-side: hints can be disabled, restricted to certain levels, and capped
 * per participant. The cap is enforced atomically (INCR-then-check) so a burst
 * of requests can't exceed maxHints. Delegates the actual hint to AiService.
 */
import prisma from '../../lib/prisma';
import { redis } from '../../lib/redis';
import { AiService, type HintTier } from '../ai.service';

interface AiConfig {
  enabled?: boolean;
  maxHints?: number;
  allowedLevels?: number[];
}

const HINT_TTL_SECONDS = 6 * 3600;

export class ContestHintService {
  static async hint(userId: string, contestId: string, contestProblemId: string, level: HintTier, userCode?: string) {
    const contest = await prisma.contest.findUnique({
      where: { id: contestId },
      select: { id: true, kind: true, aiConfig: true },
    });
    if (!contest || contest.kind !== 'official') throw new Error('Contest not found');

    const cfg = (contest.aiConfig ?? {}) as AiConfig;
    if (cfg.enabled === false) throw new Error('AI hints are disabled for this contest');

    const allowed = Array.isArray(cfg.allowedLevels) && cfg.allowedLevels.length ? cfg.allowedLevels : [1, 2, 3, 4];
    if (!allowed.includes(level)) throw new Error('That hint level is not allowed');

    const maxHints = typeof cfg.maxHints === 'number' ? cfg.maxHints : Infinity;

    // Atomic usage count: increment first, roll back + reject if over the cap.
    const key = `hints:${contestId}:${userId}`;
    let used: number;
    try {
      used = await redis.incr(key);
      if (used === 1) await redis.expire(key, HINT_TTL_SECONDS);
    } catch {
      used = 1; // Redis down → don't block the hint, just can't enforce the cap
    }
    if (used > maxHints) {
      try { await redis.decr(key); } catch { /* best-effort */ }
      throw new Error('Hint limit reached for this contest');
    }

    const problem = await prisma.contestProblem.findFirst({
      where: { id: contestProblemId, contestId },
      select: { title: true, statementHtml: true, difficulty: true },
    });
    if (!problem) throw new Error('Problem not found in this contest');

    const hint = await AiService.leveledHint(
      { title: problem.title, statementHtml: problem.statementHtml, difficulty: problem.difficulty },
      level,
      userCode,
    );

    // Durable audit trail (best-effort; the Redis counter is the live cap).
    prisma.aiHintLog.create({ data: { userId, contestId, contestProblemId, level } }).catch(() => {});

    return { hint, level, hintsUsed: used, maxHints: Number.isFinite(maxHints) ? maxHints : null };
  }
}
