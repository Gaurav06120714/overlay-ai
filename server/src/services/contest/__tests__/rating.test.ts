import { describe, it, expect } from 'vitest';
import { RatingService } from '../rating.service';
import { computeCoinRewards, PARTICIPATION_COINS } from '../reward.service';

describe('RatingService (Codeforces-style)', () => {
  it('no change with fewer than two participants', () => {
    const out = RatingService.computeChanges([{ userId: 'a', rating: 1500, rank: 1 }]);
    expect(out[0].change).toBe(0);
    expect(out[0].newRating).toBe(1500);
  });

  it('equal ratings: winner gains, loser loses (roughly symmetric)', () => {
    const out = RatingService.computeChanges([
      { userId: 'w', rating: 1500, rank: 1 },
      { userId: 'l', rating: 1500, rank: 2 },
    ]);
    const w = out.find((o) => o.userId === 'w')!;
    const l = out.find((o) => o.userId === 'l')!;
    expect(w.change).toBeGreaterThan(0);
    expect(l.change).toBeLessThan(0);
    expect(w.change + l.change).toBeGreaterThanOrEqual(-2);
    expect(w.change + l.change).toBeLessThanOrEqual(2); // ~zero-sum
  });

  it('rewards an upset: a lower-rated player beating a higher-rated one gains more', () => {
    const out = RatingService.computeChanges([
      { userId: 'underdog', rating: 1200, rank: 1 },
      { userId: 'favorite', rating: 2000, rank: 2 },
    ]);
    const under = out.find((o) => o.userId === 'underdog')!;
    const fav = out.find((o) => o.userId === 'favorite')!;
    expect(under.change).toBeGreaterThan(0);
    expect(fav.change).toBeLessThan(0);
    // The upset winner should gain a healthy amount.
    expect(under.change).toBeGreaterThan(20);
  });

  it('rank order is respected: better rank ⇒ higher (or equal) change among equals', () => {
    const out = RatingService.computeChanges([
      { userId: 'a', rating: 1500, rank: 1 },
      { userId: 'b', rating: 1500, rank: 2 },
      { userId: 'c', rating: 1500, rank: 3 },
    ]);
    const by = Object.fromEntries(out.map((o) => [o.userId, o.change]));
    expect(by['a']).toBeGreaterThanOrEqual(by['b']);
    expect(by['b']).toBeGreaterThanOrEqual(by['c']);
  });

  it('performanceRating exceeds own rating for a strong result', () => {
    const out = RatingService.computeChanges([
      { userId: 'a', rating: 1500, rank: 1 },
      { userId: 'b', rating: 1800, rank: 2 },
      { userId: 'c', rating: 1600, rank: 3 },
    ]);
    const a = out.find((o) => o.userId === 'a')!;
    expect(a.performanceRating).toBeGreaterThan(1500);
  });
});

describe('computeCoinRewards', () => {
  it('winner gets the full prize + participation; coins decay by rank', () => {
    const out = computeCoinRewards(
      [
        { userId: 'a', rank: 1, solved: 3 },
        { userId: 'b', rank: 2, solved: 2 },
        { userId: 'c', rank: 3, solved: 1 },
      ],
      120,
    );
    const by = Object.fromEntries(out.map((o) => [o.userId, o.coins]));
    expect(by['a']).toBe(120 + PARTICIPATION_COINS);
    expect(by['b']).toBe(60 + PARTICIPATION_COINS);
    expect(by['c']).toBe(40 + PARTICIPATION_COINS);
  });

  it('no prize when coinReward is 0, but participation still applies to solvers', () => {
    const out = computeCoinRewards([{ userId: 'a', rank: 1, solved: 2 }, { userId: 'b', rank: 2, solved: 0 }], 0);
    expect(out.find((o) => o.userId === 'a')!.coins).toBe(PARTICIPATION_COINS);
    expect(out.find((o) => o.userId === 'b')!.coins).toBe(0); // solved nothing
  });

  it('ranks beyond the prize limit get participation only', () => {
    const out = computeCoinRewards([{ userId: 'z', rank: 25, solved: 1 }], 100);
    expect(out[0].coins).toBe(PARTICIPATION_COINS);
  });
});
