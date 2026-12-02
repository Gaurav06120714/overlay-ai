import { describe, it, expect } from 'vitest';
import {
  computeParticipantStanding,
  rankStandings,
  problemScore,
  type ScoringConfig,
  type ScoringProblem,
  type ScoringSubmission,
} from '../scoring.service';

const START = new Date('2026-01-01T00:00:00Z');
const at = (min: number) => new Date(START.getTime() + min * 60000);
const P: ScoringProblem[] = [
  { id: 'A', points: 100 },
  { id: 'B', points: 200 },
];

function sub(pid: string, min: number, accepted: boolean, passed = 0, total = 0, penalized = true): ScoringSubmission {
  return { contestProblemId: pid, accepted, testsPassed: passed, testsTotal: total, penalized, createdAt: at(min) };
}

describe('ACM scoring', () => {
  const cfg: ScoringConfig = { mode: 'acm', penaltyMinutes: 20, startAt: START };

  it('scores solved count and ICPC penalty (time + wrong×penalty)', () => {
    // A: wrong at 5, wrong at 8, AC at 10 → penalty = 10 + 2*20 = 50
    // B: AC at 30, no wrongs → penalty = 30
    const s = computeParticipantStanding(cfg, P, [
      sub('A', 5, false), sub('A', 8, false), sub('A', 10, true),
      sub('B', 30, true),
    ]);
    expect(s.solvedCount).toBe(2);
    expect(s.score).toBe(2); // acm score = solved count
    expect(s.penalty).toBe(50 + 30);
    expect(s.perProblem['A'].attempts).toBe(2);
    expect(s.perProblem['A'].penalty).toBe(50);
    expect(s.lastAcceptedAt).toEqual(at(30));
  });

  it('no penalty for an unsolved problem, and wrongs after AC do not count', () => {
    const s = computeParticipantStanding(cfg, P, [
      sub('A', 10, true), sub('A', 12, false), // post-AC wrong ignored
      sub('B', 5, false), // B never solved
    ]);
    expect(s.solvedCount).toBe(1);
    expect(s.penalty).toBe(10); // only A, 0 wrongs before AC
    expect(s.perProblem['B'].solved).toBe(false);
    expect(s.perProblem['B'].penalty).toBe(0);
  });

  it('compile errors (penalized:false) do not add wrong-attempt penalty', () => {
    const s = computeParticipantStanding(cfg, P, [
      sub('A', 3, false, 0, 0, false), // compile error
      sub('A', 6, true),
    ]);
    expect(s.perProblem['A'].attempts).toBe(0);
    expect(s.penalty).toBe(6);
  });
});

describe('points & partial scoring', () => {
  it('points: full points per solved problem, penalty = minutes to last AC', () => {
    const cfg: ScoringConfig = { mode: 'points', penaltyMinutes: 20, startAt: START };
    const s = computeParticipantStanding(cfg, P, [sub('A', 10, true), sub('B', 25, true)]);
    expect(s.score).toBe(300);
    expect(s.penalty).toBe(25);
  });

  it('partial: floor(points × passed/total) when not fully solved', () => {
    const cfg: ScoringConfig = { mode: 'partial', penaltyMinutes: 20, startAt: START };
    // B not solved, best 3/8 of 200 = floor(75) = 75; A solved = 100
    const s = computeParticipantStanding(cfg, P, [sub('A', 5, true), sub('B', 9, false, 3, 8)]);
    expect(s.perProblem['B'].score).toBe(75);
    expect(s.score).toBe(175);
  });

  it('problemScore is monotonic in passed tests (partial)', () => {
    const p = { id: 'X', points: 100 };
    expect(problemScore(p, 'partial', 0, 10, false)).toBe(0);
    expect(problemScore(p, 'partial', 5, 10, false)).toBe(50);
    expect(problemScore(p, 'partial', 10, 10, true)).toBe(100);
  });
});

describe('rankStandings (deterministic)', () => {
  it('orders by score desc, penalty asc, lastAC asc, userId stable', () => {
    const ranked = rankStandings([
      { userId: 'u3', score: 2, penalty: 90, lastAcceptedAt: at(90) },
      { userId: 'u1', score: 2, penalty: 50, lastAcceptedAt: at(50) },
      { userId: 'u2', score: 3, penalty: 200, lastAcceptedAt: at(200) },
    ]);
    expect(ranked.map((r) => r.userId)).toEqual(['u2', 'u1', 'u3']);
    expect(ranked.map((r) => r.rank)).toEqual([1, 2, 3]);
  });

  it('ties (same score+penalty+lastAC) share a rank; next distinct row skips', () => {
    const ranked = rankStandings([
      { userId: 'b', score: 5, penalty: 10, lastAcceptedAt: at(10) },
      { userId: 'a', score: 5, penalty: 10, lastAcceptedAt: at(10) },
      { userId: 'c', score: 3, penalty: 5, lastAcceptedAt: at(5) },
    ]);
    expect(ranked.map((r) => [r.userId, r.rank])).toEqual([['a', 1], ['b', 1], ['c', 3]]);
  });

  it('is stable regardless of input order (no race-induced flapping)', () => {
    const rows = [
      { userId: 'x', score: 1, penalty: 5, lastAcceptedAt: at(5) },
      { userId: 'y', score: 1, penalty: 5, lastAcceptedAt: at(5) },
    ];
    const a = rankStandings(rows).map((r) => r.userId);
    const b = rankStandings(rows.slice().reverse()).map((r) => r.userId);
    expect(a).toEqual(b); // deterministic userId tie-break
  });
});
