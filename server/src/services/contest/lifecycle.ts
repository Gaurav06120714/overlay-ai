/*
 * Contest lifecycle — the server-authoritative state machine (Phase 2).
 *
 * Pure + testable. Two concerns:
 *   1. Which manual/worker transitions are legal (assertTransition).
 *   2. Given the contest schedule and the SERVER clock, what is allowed right
 *      now — canRegister / canSubmit / effective phase. The frontend clock is
 *      never trusted; every gate here takes `now` from the caller (the server).
 *
 * Automated transitions (upcoming→live→ended→…) are driven by workers in Phase 4;
 * this module only decides legality and time-window membership.
 */

export type ContestStatus =
  | 'draft'
  | 'upcoming'
  | 'registration_open'
  | 'live'
  | 'paused'
  | 'ended'
  | 'judging'
  | 'finalized'
  | 'cancelled';

// Legal transitions for OFFICIAL contests. Informal contests keep their own
// draft→live→ended path and never enter this machine.
export const ALLOWED_TRANSITIONS: Record<ContestStatus, ContestStatus[]> = {
  draft: ['upcoming', 'registration_open', 'cancelled'],
  upcoming: ['registration_open', 'live', 'cancelled'],
  registration_open: ['upcoming', 'live', 'cancelled'],
  live: ['paused', 'ended', 'cancelled'],
  paused: ['live', 'ended', 'cancelled'],
  ended: ['judging', 'finalized'],
  judging: ['finalized'],
  finalized: [],
  cancelled: [],
};

export function canTransition(from: ContestStatus, to: ContestStatus): boolean {
  return ALLOWED_TRANSITIONS[from]?.includes(to) ?? false;
}

export function assertTransition(from: ContestStatus, to: ContestStatus): void {
  if (from === to) return;
  if (!canTransition(from, to)) {
    throw new Error(`Illegal contest transition: ${from} → ${to}`);
  }
}

export interface ContestSchedule {
  status: ContestStatus;
  registrationStartsAt: Date | null;
  registrationEndsAt: Date | null;
  scheduledStartAt: Date | null;
  scheduledEndAt: Date | null;
  /** actual start/end once triggered (overrides scheduled when set) */
  startedAt: Date | null;
  endedAt: Date | null;
  durationMin: number;
}

/** Effective end = explicit end, else start + duration, else scheduledEnd. */
export function effectiveEnd(c: ContestSchedule): Date | null {
  if (c.endedAt) return c.endedAt;
  const start = c.startedAt ?? c.scheduledStartAt;
  if (start) return new Date(start.getTime() + c.durationMin * 60000);
  return c.scheduledEndAt;
}

export function effectiveStart(c: ContestSchedule): Date | null {
  return c.startedAt ?? c.scheduledStartAt;
}

/**
 * Is the contest live *right now* by the server clock? A contest is live if its
 * status permits AND now ∈ [start, end). `paused` is never live even inside the
 * window. `cancelled`/`finalized`/`ended` are never live.
 */
export function isLive(c: ContestSchedule, now: Date): boolean {
  if (c.status === 'paused' || c.status === 'cancelled' || c.status === 'ended' || c.status === 'finalized' || c.status === 'judging') {
    return false;
  }
  const start = effectiveStart(c);
  const end = effectiveEnd(c);
  if (!start || !end) return c.status === 'live';
  return now.getTime() >= start.getTime() && now.getTime() < end.getTime();
}

export function hasEnded(c: ContestSchedule, now: Date): boolean {
  if (c.status === 'ended' || c.status === 'judging' || c.status === 'finalized') return true;
  const end = effectiveEnd(c);
  return end != null && now.getTime() >= end.getTime();
}

/** Registration is open within the registration window (and before the contest ends). */
export function canRegister(c: ContestSchedule, now: Date): boolean {
  if (c.status === 'cancelled' || c.status === 'draft') return false;
  if (hasEnded(c, now)) return false;
  const rs = c.registrationStartsAt;
  const re = c.registrationEndsAt ?? effectiveStart(c); // default: until the contest starts
  if (rs && now.getTime() < rs.getTime()) return false;
  if (re && now.getTime() > re.getTime()) return false;
  return true;
}

/** Submissions are accepted only while the contest is live by the server clock. */
export function canSubmit(c: ContestSchedule, now: Date): boolean {
  return isLive(c, now);
}
