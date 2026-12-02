/*
 * Single-elimination bracket generation (Phase 7) — pure + testable.
 *
 * Produces the full match grid for a seeded field, padding to the next power of
 * two with byes (null opponents). Advancement is STRUCTURAL, computed by
 * nextSlot() rather than stored, so the persistence layer only needs the grid.
 */

export interface MatchSpec {
  roundIndex: number;
  position: number;
  player1Id: string | null;
  player2Id: string | null;
}
export interface Bracket {
  size: number; // padded bracket size (power of two)
  rounds: number; // number of rounds (log2 size)
  matches: MatchSpec[];
}

export function nextPow2(n: number): number {
  let p = 1;
  while (p < n) p *= 2;
  return p;
}

/**
 * Standard seeding slot order for a bracket of `size`: returns the seed numbers
 * (1..size) in bracket-slot order, so seed 1 and seed 2 can only meet in the
 * final, top seeds meet the weakest first, etc.
 */
export function seedOrder(size: number): number[] {
  let seeds = [1, 2];
  while (seeds.length < size) {
    const total = seeds.length * 2 + 1;
    const next: number[] = [];
    for (const s of seeds) {
      next.push(s);
      next.push(total - s);
    }
    seeds = next;
  }
  return seeds;
}

/**
 * Where the winner of (roundIndex, position) advances to. Even positions feed the
 * next match's player-1 slot, odd positions player-2.
 */
export function nextSlot(roundIndex: number, position: number): { roundIndex: number; position: number; slot: 1 | 2 } {
  return { roundIndex: roundIndex + 1, position: Math.floor(position / 2), slot: position % 2 === 0 ? 1 : 2 };
}

/** Build the bracket. `playerIds` are already ordered by seed (index 0 = seed 1). */
export function generateSingleElim(playerIds: string[]): Bracket {
  const n = playerIds.length;
  if (n < 2) throw new Error('A tournament needs at least two participants');

  const size = nextPow2(n);
  const rounds = Math.round(Math.log2(size));
  const order = seedOrder(size); // seed number per slot
  const slotPlayer = order.map((seed) => (seed <= n ? playerIds[seed - 1] : null));

  const matches: MatchSpec[] = [];
  // Round 0 — seeded players (nulls are byes).
  for (let p = 0; p < size / 2; p++) {
    matches.push({ roundIndex: 0, position: p, player1Id: slotPlayer[2 * p], player2Id: slotPlayer[2 * p + 1] });
  }
  // Later rounds — empty, filled by advancement.
  for (let r = 1; r < rounds; r++) {
    const count = size / Math.pow(2, r + 1);
    for (let p = 0; p < count; p++) {
      matches.push({ roundIndex: r, position: p, player1Id: null, player2Id: null });
    }
  }
  return { size, rounds, matches };
}
