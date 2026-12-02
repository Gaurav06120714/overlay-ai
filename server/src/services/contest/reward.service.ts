/*
 * Contest coin rewards (Phase 5) — pure calc, applied idempotently by finalize().
 *
 * Contest.coinReward is the winner's prize. Coins decay harmonically by rank
 * (rank r → floor(prize / r)) for the top ranks, and anyone who solved at least
 * one problem gets a small participation coin. No hardcoded numbers in callers.
 */

export interface RewardInput {
  userId: string;
  rank: number | null;
  solved: number;
}
export interface RewardResult {
  userId: string;
  coins: number;
}

export const PARTICIPATION_COINS = 5;
const PRIZE_RANK_LIMIT = 10; // ranks beyond this get no prize share (only participation)

export function computeCoinRewards(rows: RewardInput[], coinReward: number): RewardResult[] {
  return rows.map((r) => {
    // No solve, no coins — placing without solving anything wins nothing.
    if (r.solved <= 0) return { userId: r.userId, coins: 0 };
    let coins = PARTICIPATION_COINS;
    if (coinReward > 0 && r.rank != null && r.rank >= 1 && r.rank <= PRIZE_RANK_LIMIT) {
      coins += Math.floor(coinReward / r.rank);
    }
    return { userId: r.userId, coins };
  });
}
