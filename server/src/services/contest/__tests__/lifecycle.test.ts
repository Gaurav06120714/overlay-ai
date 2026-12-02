import { describe, it, expect } from 'vitest';
import {
  assertTransition,
  canTransition,
  isLive,
  canRegister,
  canSubmit,
  hasEnded,
  type ContestSchedule,
  type ContestStatus,
} from '../lifecycle';

function sched(over: Partial<ContestSchedule>): ContestSchedule {
  return {
    status: 'live',
    registrationStartsAt: null,
    registrationEndsAt: null,
    scheduledStartAt: null,
    scheduledEndAt: null,
    startedAt: null,
    endedAt: null,
    durationMin: 120,
    ...over,
  };
}

const T0 = new Date('2026-01-01T10:00:00Z');
const mins = (n: number) => new Date(T0.getTime() + n * 60000);

describe('state machine', () => {
  it('allows only legal transitions', () => {
    expect(canTransition('draft', 'registration_open')).toBe(true);
    expect(canTransition('live', 'ended')).toBe(true);
    expect(canTransition('ended', 'finalized')).toBe(true);
    expect(canTransition('finalized', 'live')).toBe(false);
    expect(canTransition('draft', 'finalized')).toBe(false);
    expect(canTransition('cancelled', 'live')).toBe(false);
  });

  it('assertTransition throws on illegal, no-ops on same-state', () => {
    expect(() => assertTransition('live', 'draft')).toThrow(/Illegal/);
    expect(() => assertTransition('live', 'live')).not.toThrow();
    expect(() => assertTransition('ended', 'judging')).not.toThrow();
  });

  it('every status has a transition entry (no undefined lookups)', () => {
    const all: ContestStatus[] = ['draft', 'upcoming', 'registration_open', 'live', 'paused', 'ended', 'judging', 'finalized', 'cancelled'];
    for (const s of all) expect(canTransition(s, s)).toBeDefined();
  });
});

describe('server-clock gates (never trust the client)', () => {
  it('isLive only inside [start, start+duration)', () => {
    const c = sched({ status: 'live', scheduledStartAt: T0, durationMin: 120 });
    expect(isLive(c, mins(-1))).toBe(false);
    expect(isLive(c, mins(0))).toBe(true);
    expect(isLive(c, mins(119))).toBe(true);
    expect(isLive(c, mins(120))).toBe(false); // end is exclusive
  });

  it('paused is never live even inside the window', () => {
    const c = sched({ status: 'paused', scheduledStartAt: T0, durationMin: 120 });
    expect(isLive(c, mins(30))).toBe(false);
    expect(canSubmit(c, mins(30))).toBe(false);
  });

  it('canSubmit tracks isLive', () => {
    const c = sched({ status: 'live', startedAt: T0, durationMin: 60 });
    expect(canSubmit(c, mins(10))).toBe(true);
    expect(canSubmit(c, mins(61))).toBe(false);
  });

  it('registration window is enforced by server time', () => {
    const c = sched({
      status: 'registration_open',
      registrationStartsAt: mins(-30),
      registrationEndsAt: mins(0),
      scheduledStartAt: mins(0),
      durationMin: 60,
    });
    expect(canRegister(c, mins(-31))).toBe(false); // before window
    expect(canRegister(c, mins(-10))).toBe(true); // inside
    expect(canRegister(c, mins(1))).toBe(false); // after window
  });

  it('registration defaults to closing at contest start when no explicit end', () => {
    const c = sched({ status: 'registration_open', scheduledStartAt: mins(10), durationMin: 60 });
    expect(canRegister(c, mins(5))).toBe(true);
    expect(canRegister(c, mins(11))).toBe(false);
  });

  it('hasEnded true after the window regardless of stale status', () => {
    const c = sched({ status: 'live', startedAt: T0, durationMin: 30 });
    expect(hasEnded(c, mins(31))).toBe(true);
    expect(canRegister(c, mins(31))).toBe(false);
  });
});
