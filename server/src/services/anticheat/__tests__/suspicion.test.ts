import { describe, it, expect } from 'vitest';
import { computeSuspicion, tierFor } from '../suspicion';

describe('tierFor', () => {
  it('maps score ranges to tiers', () => {
    expect(tierFor(0)).toBe('NORMAL');
    expect(tierFor(30)).toBe('NORMAL');
    expect(tierFor(31)).toBe('SUSPICIOUS');
    expect(tierFor(60)).toBe('SUSPICIOUS');
    expect(tierFor(61)).toBe('HIGH_RISK');
    expect(tierFor(80)).toBe('HIGH_RISK');
    expect(tierFor(81)).toBe('CRITICAL');
    expect(tierFor(100)).toBe('CRITICAL');
  });
});

describe('computeSuspicion', () => {
  it('clean player scores 0 / NORMAL', () => {
    const s = computeSuspicion({ focusLost: 0, pastes: 0, pasteMaxChars: 0, similarityFlags: 0, fastSolves: 0, multiSessions: 0 });
    expect(s.score).toBe(0);
    expect(s.tier).toBe('NORMAL');
  });

  it('one near-duplicate reads SUSPICIOUS, two read HIGH_RISK (dominant signal)', () => {
    const one = computeSuspicion({ focusLost: 0, pastes: 0, pasteMaxChars: 0, similarityFlags: 1, fastSolves: 0, multiSessions: 0 });
    expect(one.score).toBe(35);
    expect(one.tier).toBe('SUSPICIOUS');
    const two = computeSuspicion({ focusLost: 0, pastes: 0, pasteMaxChars: 0, similarityFlags: 2, fastSolves: 0, multiSessions: 0 });
    expect(two.score).toBe(70);
    expect(two.tier).toBe('HIGH_RISK');
  });

  it('combined heavy signals reach CRITICAL', () => {
    const s = computeSuspicion({ focusLost: 10, pastes: 10, pasteMaxChars: 5000, similarityFlags: 3, fastSolves: 0, multiSessions: 0 });
    expect(s.score).toBe(100); // 30 + 30 + 25 + 40 clamped to 100
    expect(s.tier).toBe('CRITICAL');
  });

  it('is monotonic — more of any signal never lowers the score', () => {
    const base = computeSuspicion({ focusLost: 1, pastes: 1, pasteMaxChars: 100, similarityFlags: 0, fastSolves: 0, multiSessions: 0 }).score;
    const more = computeSuspicion({ focusLost: 2, pastes: 1, pasteMaxChars: 100, similarityFlags: 0, fastSolves: 0, multiSessions: 0 }).score;
    expect(more).toBeGreaterThanOrEqual(base);
  });

  it('per-signal caps prevent one noisy signal from dominating', () => {
    const s = computeSuspicion({ focusLost: 100, pastes: 0, pasteMaxChars: 0, similarityFlags: 0, fastSolves: 0, multiSessions: 0 });
    expect(s.breakdown.focus).toBe(24); // capped even at 100 focus losses (weak signal)
    expect(s.tier).toBe('NORMAL');
  });

  it('an impossibly-fast solve is a strong signal', () => {
    const one = computeSuspicion({ focusLost: 0, pastes: 0, pasteMaxChars: 0, similarityFlags: 0, fastSolves: 1, multiSessions: 0 });
    expect(one.breakdown.fastSolve).toBe(20);
    const two = computeSuspicion({ focusLost: 0, pastes: 0, pasteMaxChars: 0, similarityFlags: 0, fastSolves: 3, multiSessions: 0 });
    expect(two.breakdown.fastSolve).toBe(40); // capped
    expect(two.tier).toBe('SUSPICIOUS');
  });

  it('multiple concurrent sessions add suspicion (capped)', () => {
    const s = computeSuspicion({ focusLost: 0, pastes: 0, pasteMaxChars: 0, similarityFlags: 0, fastSolves: 0, multiSessions: 3 });
    expect(s.breakdown.multiSession).toBe(30); // 3*15 capped at 30
  });

  it('a fast solve + a copied submission compounds toward CRITICAL', () => {
    const s = computeSuspicion({ focusLost: 0, pastes: 0, pasteMaxChars: 0, similarityFlags: 2, fastSolves: 2, multiSessions: 0 });
    expect(s.score).toBe(100); // 70 + 40 clamped
    expect(s.tier).toBe('CRITICAL');
  });
});
