/*
 * Contest rating — a Codeforces-style Elo system (Phase 5).
 *
 * Pure + side-effect-free so the algorithm lives in ONE place and is swappable
 * (spec #14: "modular so it can later be replaced"). finalize() feeds it
 * {userId, rating, rank} rows and persists the returned changes.
 *
 * Algorithm (the published Codeforces method):
 *   seed_i      = 1 + Σ_{j≠i} P(j ranks above i)          (expected rank)
 *   m_i         = sqrt(seed_i · actualRank_i)             (geometric mean)
 *   need_i      = rating R whose seed equals m_i          (binary search)
 *   delta_i     = (need_i − rating_i) / 2
 *   then two adjustments keep the field roughly zero-sum and damp the top.
 * performanceRating = need_i.
 */

export interface RatingInput {
  userId: string;
  rating: number;
  rank: number; // 1-based actual place; ties share a rank
}
export interface RatingChange {
  userId: string;
  oldRating: number;
  newRating: number;
  change: number;
  performanceRating: number;
}

/** Probability that a player rated `a` finishes ABOVE a player rated `b`. */
function winProbability(a: number, b: number): number {
  return 1 / (1 + Math.pow(10, (b - a) / 400));
}

/** Expected rank (seed) of a hypothetical rating R against the given field. */
function seedForRating(r: number, field: number[]): number {
  let seed = 1;
  for (const o of field) seed += winProbability(o, r);
  return seed;
}

/** Rating whose seed against `field` equals `targetRank` (monotonic → binary search). */
function ratingForRank(targetRank: number, field: number[]): number {
  let lo = 1;
  let hi = 8000;
  for (let iter = 0; iter < 50; iter++) {
    const mid = (lo + hi) / 2;
    // seed decreases as rating increases.
    if (seedForRating(mid, field) < targetRank) hi = mid;
    else lo = mid;
  }
  return Math.round((lo + hi) / 2);
}

export class RatingService {
  /**
   * Compute rating deltas for one contest. Ratings unchanged when fewer than two
   * participants (nothing to rank against).
   */
  static computeChanges(inputs: RatingInput[]): RatingChange[] {
    const n = inputs.length;
    if (n < 2) {
      return inputs.map((p) => ({
        userId: p.userId,
        oldRating: p.rating,
        newRating: p.rating,
        change: 0,
        performanceRating: p.rating,
      }));
    }

    const ratings = inputs.map((p) => p.rating);
    const need = new Array<number>(n);
    const delta = new Array<number>(n);

    for (let i = 0; i < n; i++) {
      // seed_i uses the full field excluding self.
      const others: number[] = [];
      for (let j = 0; j < n; j++) if (j !== i) others.push(ratings[j]);
      const seed = seedForRating(ratings[i], others);
      const m = Math.sqrt(seed * inputs[i].rank);
      need[i] = ratingForRank(m, others);
      delta[i] = (need[i] - ratings[i]) / 2;
    }

    // Adjustment 1 — keep the sum of deltas close to zero.
    const order = [...inputs.keys()].sort((a, b) => ratings[b] - ratings[a]);
    let sumDelta = 0;
    for (let i = 0; i < n; i++) sumDelta += delta[i];
    const inc1 = -sumDelta / n - 1;
    for (let i = 0; i < n; i++) delta[i] += inc1;

    // Adjustment 2 — damp inflation among the strongest participants.
    const s = Math.min(n, Math.round(4 * Math.sqrt(n)));
    let sumTop = 0;
    for (let k = 0; k < s; k++) sumTop += delta[order[k]];
    const inc2 = Math.min(Math.max(-sumTop / s, -10), 0);
    for (let i = 0; i < n; i++) delta[i] += inc2;

    return inputs.map((p, i) => {
      const change = Math.round(delta[i]);
      return {
        userId: p.userId,
        oldRating: p.rating,
        newRating: p.rating + change,
        change,
        performanceRating: need[i],
      };
    });
  }
}
