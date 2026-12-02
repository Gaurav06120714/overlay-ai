/*
 * Reusable, side-effect-free contest scoring engine (Phase 2).
 *
 * Pure functions only — no Prisma, no I/O — so scoring/penalty/ranking rules
 * live in ONE place and are exhaustively unit-testable. The persistence layer
 * (official-contest.service) feeds these plain shapes in and stores the result.
 *
 * Supported modes (Contest.scoring):
 *   acm     — rank by solved count; ties by ICPC penalty
 *             (minutes to first AC + wrongAttempts × penaltyMinutes, per solved problem)
 *   points  — rank by sum of per-problem points (full points on solve, else 0)
 *   partial — like points, but a problem earns floor(points × bestPassed / total)
 *
 * Ranking is deterministic (see rankStandings) so two simultaneous submissions
 * can never produce inconsistent standings.
 */

export type ScoringMode = 'acm' | 'points' | 'partial';

export interface ScoringProblem {
  id: string;
  points: number;
  scoringType?: 'binary' | 'partial';
}

/** One judged submission for a single user, in the fields scoring needs. */
export interface ScoringSubmission {
  contestProblemId: string;
  accepted: boolean;
  /** best tests passed on this submission (partial mode) */
  testsPassed?: number | null;
  testsTotal?: number | null;
  /** whether this attempt should count toward ACM wrong-attempt penalty */
  penalized?: boolean; // false for compile errors (ICPC convention), else true
  createdAt: Date;
}

export interface PerProblemCell {
  solved: boolean;
  attempts: number; // penalized wrong attempts before the first AC
  pending: number; // attempts not yet judged (reserved; 0 here since we judge synchronously)
  score: number; // points earned on this problem
  penalty: number; // ICPC penalty contribution (minutes), 0 in points/partial
  firstAcceptedAt: Date | null;
}

export interface ParticipantStanding {
  score: number;
  penalty: number;
  solvedCount: number;
  lastAcceptedAt: Date | null;
  perProblem: Record<string, PerProblemCell>;
}

export interface ScoringConfig {
  mode: ScoringMode;
  penaltyMinutes: number; // ACM wrong-submission penalty
  startAt: Date; // authoritative contest start
}

function minutesBetween(start: Date, end: Date): number {
  return Math.max(0, Math.floor((end.getTime() - start.getTime()) / 60000));
}

/** Points earned on one problem given the best submission on it. */
export function problemScore(
  problem: ScoringProblem,
  mode: ScoringMode,
  bestPassed: number,
  total: number,
  solved: boolean,
): number {
  if (mode === 'acm') return solved ? 1 : 0; // acm "score" is solved-count
  if (mode === 'points') return solved ? problem.points : 0;
  // partial
  if (solved) return problem.points;
  if (!total || bestPassed <= 0) return 0;
  return Math.floor((problem.points * bestPassed) / total);
}

/**
 * Compute one participant's standing from their submissions across the contest.
 * Submissions may arrive in any order; we sort by createdAt internally.
 */
export function computeParticipantStanding(
  cfg: ScoringConfig,
  problems: ScoringProblem[],
  submissions: ScoringSubmission[],
): ParticipantStanding {
  const byProblem = new Map<string, ScoringSubmission[]>();
  for (const p of problems) byProblem.set(p.id, []);
  for (const s of submissions) {
    const arr = byProblem.get(s.contestProblemId);
    if (arr) arr.push(s); // ignore submissions to problems not in the contest
  }

  const perProblem: Record<string, PerProblemCell> = {};
  let score = 0;
  let penalty = 0;
  let solvedCount = 0;
  let lastAcceptedAt: Date | null = null;

  for (const problem of problems) {
    const subs = (byProblem.get(problem.id) ?? []).slice().sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    let wrongBefore = 0;
    let firstAcceptedAt: Date | null = null;
    let bestPassed = 0;

    for (const s of subs) {
      const passed = s.testsPassed ?? 0;
      const total = s.testsTotal ?? 0;
      if (total > 0) bestPassed = Math.max(bestPassed, passed);
      if (s.accepted) {
        firstAcceptedAt = s.createdAt;
        break; // first AC ends the attempt sequence for penalty purposes
      }
      if (s.penalized !== false) wrongBefore += 1;
    }

    const solved = firstAcceptedAt != null;
    const total = subs.find((s) => (s.testsTotal ?? 0) > 0)?.testsTotal ?? 0;
    const pts = problemScore(problem, cfg.mode, bestPassed, total, solved);

    let cellPenalty = 0;
    if (solved) {
      solvedCount += 1;
      if (cfg.mode === 'acm') {
        cellPenalty = minutesBetween(cfg.startAt, firstAcceptedAt!) + wrongBefore * cfg.penaltyMinutes;
        penalty += cellPenalty;
      }
      if (!lastAcceptedAt || firstAcceptedAt!.getTime() > lastAcceptedAt.getTime()) {
        lastAcceptedAt = firstAcceptedAt;
      }
    }
    score += pts;

    perProblem[problem.id] = {
      solved,
      attempts: wrongBefore,
      pending: 0,
      score: pts,
      penalty: cellPenalty,
      firstAcceptedAt,
    };
  }

  // points/partial: penalty is a tie-break on total solve time (minutes of last AC).
  if (cfg.mode !== 'acm') {
    penalty = lastAcceptedAt ? minutesBetween(cfg.startAt, lastAcceptedAt) : 0;
  }

  return { score, penalty, solvedCount, lastAcceptedAt, perProblem };
}

export interface RankableRow {
  userId: string;
  score: number;
  penalty: number;
  lastAcceptedAt: Date | null;
}
export interface RankedRow extends RankableRow {
  rank: number;
}

/**
 * Deterministic ranking: higher score, then lower penalty, then earlier last
 * accepted submission, then stable userId. Equal (score, penalty, lastAC) share
 * a rank; the next distinct row gets the "standard competition" rank (1,2,2,4).
 */
export function rankStandings(rows: RankableRow[]): RankedRow[] {
  const sorted = rows.slice().sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.penalty !== b.penalty) return a.penalty - b.penalty;
    const at = a.lastAcceptedAt ? a.lastAcceptedAt.getTime() : Infinity;
    const bt = b.lastAcceptedAt ? b.lastAcceptedAt.getTime() : Infinity;
    if (at !== bt) return at - bt;
    return a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0;
  });

  const out: RankedRow[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const r = sorted[i];
    const prev = out[i - 1];
    const tie =
      prev &&
      prev.score === r.score &&
      prev.penalty === r.penalty &&
      (prev.lastAcceptedAt?.getTime() ?? Infinity) === (r.lastAcceptedAt?.getTime() ?? Infinity);
    out.push({ ...r, rank: tie ? prev!.rank : i + 1 });
  }
  return out;
}
