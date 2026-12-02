/*
 * Suspicion scoring (Phase 9) — pure + tested.
 *
 * Aggregates behavioural + similarity signals into a single 0–100 score and a
 * risk tier. Deliberately NEVER auto-bans (spec #18): a high score flags a user
 * for human review, and the raw evidence is kept so an admin can judge.
 */

export type RiskTier = 'NORMAL' | 'SUSPICIOUS' | 'HIGH_RISK' | 'CRITICAL';

export interface Signals {
  focusLost: number; // times the tab/window lost focus during the contest
  pastes: number; // significant paste events
  pasteMaxChars: number; // largest single paste
  similarityFlags: number; // submissions flagged as near-duplicate of another user
  fastSolves: number; // accepted solves that arrived impossibly fast (leaked/pre-solved)
  multiSessions: number; // concurrent active sessions beyond the first (shared/multi-account)
}

export interface Suspicion {
  score: number; // 0..100
  tier: RiskTier;
  breakdown: Record<string, number>;
}

const clamp = (n: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, n));

export function tierFor(score: number): RiskTier {
  if (score <= 30) return 'NORMAL';
  if (score <= 60) return 'SUSPICIOUS';
  if (score <= 80) return 'HIGH_RISK';
  return 'CRITICAL';
}

/**
 * Weighted, capped-per-signal sum. Caps stop any single signal from dominating,
 * so the score reflects a *pattern* of behaviour rather than one noisy event.
 *
 * Weighting reflects how strongly each signal indicates *cheating* vs noise:
 *   similarity (a near-duplicate submission) is the clearest signal and is
 *   weighted so a single flag already reads SUSPICIOUS and two read HIGH_RISK;
 *   focus-loss (tab switching) is the weakest and heavily capped.
 */
export function computeSuspicion(s: Signals): Suspicion {
  const focus = clamp(s.focusLost * 8, 0, 24); // weak signal — tab switching happens
  const paste = clamp(s.pastes * 12, 0, 36);
  const bigPaste = s.pasteMaxChars >= 2000 ? 25 : s.pasteMaxChars >= 500 ? 15 : 0;
  const similarity = clamp(s.similarityFlags * 35, 0, 70); // dominant — copied code
  const fastSolve = clamp(s.fastSolves * 20, 0, 40); // strong — a solve too fast to be genuine
  const multiSession = clamp(s.multiSessions * 15, 0, 30); // multiple concurrent sessions

  const breakdown = { focus, paste, bigPaste, similarity, fastSolve, multiSession };
  const score = clamp(focus + paste + bigPaste + similarity + fastSolve + multiSession, 0, 100);
  return { score, tier: tierFor(score), breakdown };
}
