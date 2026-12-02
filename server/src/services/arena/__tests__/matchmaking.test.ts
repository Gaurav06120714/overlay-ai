import { describe, it, expect } from 'vitest';
import { bandFor, findMatches, type PoolEntry } from '../matchmaking.service';
import { pickWinner, type MatchMember } from '../arena-match.service';

const T0 = 1_000_000_000_000;
const entry = (userId: string, rating: number, waitedSec = 0, platform = 'cv'): PoolEntry => ({
  userId, rating, joinedAt: T0 - waitedSec * 1000, platform,
});

describe('bandFor', () => {
  it('widens with wait time and caps at maxBand', () => {
    expect(bandFor(0)).toBe(100);
    expect(bandFor(10_000)).toBe(100 + 10 * 25); // 350
    expect(bandFor(1_000_000)).toBe(1000); // capped
  });
});

describe('findMatches', () => {
  it('pairs close ratings immediately', () => {
    const pairs = findMatches([entry('a', 1500), entry('b', 1540)], T0);
    expect(pairs).toHaveLength(1);
    expect(pairs[0].map((p) => p.userId).sort()).toEqual(['a', 'b']);
  });

  it('does NOT pair far-apart ratings at t=0, but does after both have waited', () => {
    const fresh = [entry('a', 1500, 0), entry('b', 1900, 0)]; // gap 400 > band 100
    expect(findMatches(fresh, T0)).toHaveLength(0);
    const waited = [entry('a', 1500, 20), entry('b', 1900, 20)]; // band 100+500=600 ≥ 400
    expect(findMatches(waited, T0)).toHaveLength(1);
  });

  it('never crosses platforms', () => {
    const pairs = findMatches([entry('a', 1500, 0, 'lc'), entry('b', 1510, 0, 'cf')], T0);
    expect(pairs).toHaveLength(0);
  });

  it('leaves an odd one out and pairs the closest', () => {
    const pairs = findMatches([entry('a', 1500), entry('b', 1510), entry('c', 1520)], T0);
    expect(pairs).toHaveLength(1); // one pair, one unmatched
    const matched = pairs[0].map((p) => p.userId);
    expect(matched).toContain('a'); // closest pair a–b
    expect(matched).toContain('b');
  });
});

describe('pickWinner', () => {
  const m = (userId: string, solved: number, score: number, lastSolveAt: Date | null = null): MatchMember => ({ userId, solved, score, lastSolveAt });

  it('more solved wins', () => {
    expect(pickWinner(m('a', 1, 100), m('b', 0, 0)).winnerId).toBe('a');
  });
  it('equal solved → higher score wins', () => {
    expect(pickWinner(m('a', 1, 100), m('b', 1, 50)).winnerId).toBe('a');
  });
  it('equal solved+score → earlier last solve wins', () => {
    const early = new Date('2026-01-01T00:01:00Z');
    const late = new Date('2026-01-01T00:05:00Z');
    expect(pickWinner(m('a', 1, 100, early), m('b', 1, 100, late)).winnerId).toBe('a');
  });
  it('identical (e.g. neither solved) → draw', () => {
    const r = pickWinner(m('a', 0, 0), m('b', 0, 0));
    expect(r.draw).toBe(true);
    expect(r.winnerId).toBeNull();
  });
});
