import { describe, it, expect } from 'vitest';
import { nextPow2, seedOrder, nextSlot, generateSingleElim } from '../bracket';

describe('bracket primitives', () => {
  it('nextPow2 rounds up to a power of two', () => {
    expect([1, 2, 3, 5, 8, 9].map(nextPow2)).toEqual([1, 2, 4, 8, 8, 16]);
  });

  it('seedOrder keeps top seeds apart (1 and 2 in opposite halves)', () => {
    expect(seedOrder(4)).toEqual([1, 4, 2, 3]);
    expect(seedOrder(8)).toEqual([1, 8, 4, 5, 2, 7, 3, 6]);
    // seed 1 in first half, seed 2 in second half.
    const o = seedOrder(8);
    expect(o.indexOf(1)).toBeLessThan(4);
    expect(o.indexOf(2)).toBeGreaterThanOrEqual(4);
  });

  it('nextSlot maps even→slot1, odd→slot2 of the next round', () => {
    expect(nextSlot(0, 0)).toEqual({ roundIndex: 1, position: 0, slot: 1 });
    expect(nextSlot(0, 1)).toEqual({ roundIndex: 1, position: 0, slot: 2 });
    expect(nextSlot(0, 2)).toEqual({ roundIndex: 1, position: 1, slot: 1 });
  });
});

describe('generateSingleElim', () => {
  it('4 players → 2 rounds, 3 matches, correct first-round pairings', () => {
    const b = generateSingleElim(['s1', 's2', 's3', 's4']);
    expect(b.size).toBe(4);
    expect(b.rounds).toBe(2);
    expect(b.matches).toHaveLength(3); // size - 1
    const r0 = b.matches.filter((m) => m.roundIndex === 0);
    expect(r0[0]).toMatchObject({ position: 0, player1Id: 's1', player2Id: 's4' }); // 1 vs 4
    expect(r0[1]).toMatchObject({ position: 1, player1Id: 's2', player2Id: 's3' }); // 2 vs 3
    // Final is empty until advancement.
    expect(b.matches.find((m) => m.roundIndex === 1)).toMatchObject({ player1Id: null, player2Id: null });
  });

  it('non-power-of-two field gets byes (nulls) and pads to next pow2', () => {
    const b = generateSingleElim(['a', 'b', 'c']); // 3 → size 4
    expect(b.size).toBe(4);
    const r0 = b.matches.filter((m) => m.roundIndex === 0);
    // seed 4 doesn't exist → seed 1 gets a bye (opponent null).
    const byeMatch = r0.find((m) => m.player1Id === 'a');
    expect(byeMatch?.player2Id).toBeNull();
  });

  it('rejects fewer than two players', () => {
    expect(() => generateSingleElim(['solo'])).toThrow(/at least two/);
  });

  it('total matches always equals size - 1', () => {
    for (const n of [2, 3, 5, 8, 9, 16]) {
      const ids = Array.from({ length: n }, (_, i) => `p${i}`);
      const b = generateSingleElim(ids);
      expect(b.matches).toHaveLength(b.size - 1);
    }
  });
});
