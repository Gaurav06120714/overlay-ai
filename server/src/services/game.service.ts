import prisma, { adminPrisma } from '../lib/prisma';

// Coins economy. 5 coins per 200 points (= score/40), + a bonus on a new personal
// best. Badges cost 1000 coins. BADGE_IDS must match web-frontend/src/constants/badges.ts.
const POINTS_PER_COIN = 40;
const NEW_HIGH_BONUS = 10;
export const BADGE_COST = 1000;
export const BADGE_IDS = [
  'bronze-byte', 'silver-syntax', 'gold-gauntlet', 'platinum-pointer', 'diamond-debugger',
  'emerald-engine', 'master-coder', 'vault-legend', 'github-verified', 'multiplatform',
  'first-blood', 'arena-champion', 'streak-keeper', 'century-club', 'social-butterfly',
];

// Per-badge unlock cost — rises with rank. MUST match `cost` in web-frontend constants/badges.ts.
export const BADGE_COSTS: Record<string, number> = {
  'bronze-byte': 500, 'silver-syntax': 1000, 'gold-gauntlet': 2000, 'platinum-pointer': 3500,
  'diamond-debugger': 5000, 'emerald-engine': 7500, 'master-coder': 12000, 'vault-legend': 25000,
  'github-verified': 1500, 'multiplatform': 3000, 'first-blood': 2000, 'arena-champion': 6000,
  'streak-keeper': 4000, 'century-club': 8000, 'social-butterfly': 3000,
};

export class GameService {
  static async submitScore(userId: string, game: string, score: number, bestTile: number) {
    if (!Number.isInteger(score) || score <= 0 || score > 1000000) {
      throw new Error('Invalid score');
    }

    // Quick power-of-2 check for tile, reasonable max (131072)
    if (!Number.isInteger(bestTile) || bestTile < 2 || bestTile > 131072 || (bestTile & (bestTile - 1)) !== 0) {
      throw new Error('Invalid tile');
    }

    // Read first to figure out greatest
    const current = await prisma.gameScore.findUnique({
      where: { userId_game: { userId, game } }
    });

    const isNewHigh = !current || score > current.bestScore;
    const newBestScore = current ? Math.max(current.bestScore, score) : score;
    const newBestTile = current ? Math.max(current.bestTile, bestTile) : bestTile;
    const coinsAwarded = Math.floor(score / POINTS_PER_COIN) + (isNewHigh ? NEW_HIGH_BONUS : 0);

    const [row, user] = await prisma.$transaction([
      prisma.gameScore.upsert({
        where: { userId_game: { userId, game } },
        create: { userId, game, bestScore: score, bestTile, plays: 1 },
        update: { bestScore: newBestScore, bestTile: newBestTile, plays: { increment: 1 } },
      }),
      prisma.user.update({
        where: { id: userId },
        data: { coins: { increment: coinsAwarded } },
        select: { coins: true },
      }),
    ]);

    return { bestScore: row.bestScore, bestTile: row.bestTile, coinsAwarded, totalCoins: user.coins, isNewHigh };
  }

  /** Coins + owned/selected badges for the current user. */
  static async getWallet(userId: string) {
    const [user, badges] = await Promise.all([
      prisma.user.findUnique({ where: { id: userId }, select: { coins: true, selectedBadge: true } }),
      prisma.userBadge.findMany({ where: { userId }, select: { badgeId: true } }),
    ]);
    // Hide internal 'sys:' markers (e.g. the one-time gift flag).
    const owned = badges.map((b) => b.badgeId).filter((id) => BADGE_IDS.includes(id));
    return { coins: user?.coins ?? 0, selectedBadge: user?.selectedBadge ?? null, badges: owned };
  }

  /** Send coins to someone you follow (or who follows you). Notifies the recipient,
   *  including an optional personal message from the sender. */
  static async sendCoins(fromUserId: string, toHandle: string, amount: number, message?: string) {
    if (!Number.isInteger(amount) || amount <= 0 || amount > 1_000_000) throw new Error('Invalid amount');
    const note = (message ?? '').trim().slice(0, 200);
    const recipient = await prisma.user.findUnique({ where: { handle: toHandle }, select: { id: true, handle: true } });
    if (!recipient) throw new Error('User not found');
    if (recipient.id === fromUserId) throw new Error('Cannot send to yourself');
    const rel = await prisma.follow.findFirst({
      where: {
        OR: [
          { followerId: fromUserId, followingId: recipient.id },
          { followerId: recipient.id, followingId: fromUserId },
        ],
      },
      select: { followerId: true },
    });
    if (!rel) throw new Error('You can only send coins to friends (people you follow)');
    const sender = await prisma.user.findUnique({ where: { id: fromUserId }, select: { coins: true, handle: true, displayName: true } });
    if (!sender || sender.coins < amount) throw new Error('Not enough coins');
    // adminPrisma bypasses RLS so we can credit the recipient + notify them.
    await adminPrisma.$transaction([
      adminPrisma.user.update({ where: { id: fromUserId }, data: { coins: { decrement: amount } } }),
      adminPrisma.user.update({ where: { id: recipient.id }, data: { coins: { increment: amount } } }),
      adminPrisma.notification.create({
        data: {
          userId: recipient.id,
          type: 'system',
          title: `💰 ${sender.displayName || sender.handle} sent you ${amount.toLocaleString()} coins`,
          body: note ? `“${note}” — spend them in the Badge Shop.` : 'Spend them in the Badge Shop.',
        },
      }),
    ]);
    return this.getWallet(fromUserId);
  }

  /** Who's online: users whose realtime socket heartbeat'd in the last 2 minutes.
   *  (web-backend refreshes lastSeenAt every 30s while a session is connected.) */
  static async onlineUsers(excludeUserId?: string) {
    const since = new Date(Date.now() - 2 * 60 * 1000);
    try {
      const [users, everLoggedIn] = await Promise.all([
        prisma.user.findMany({
          where: { deletedAt: null, lastSeenAt: { gte: since } },
          orderBy: { lastSeenAt: 'desc' },
          take: 50,
          select: { handle: true, displayName: true, avatarUrl: true, selectedBadge: true, lastSeenAt: true },
        }),
        prisma.user.count({ where: { lastSeenAt: { not: null } } }),
      ]);
      return { online: users, count: users.length, everLoggedIn };
    } catch {
      // lastSeenAt column not migrated yet — degrade instead of 500ing.
      return { online: [], count: 0, everLoggedIn: 0 };
    }
  }

  /** Top users by coin balance. */
  static async coinsLeaderboard() {
    return prisma.user.findMany({
      where: { deletedAt: null, coins: { gt: 0 } },
      orderBy: { coins: 'desc' },
      take: 20,
      select: { handle: true, displayName: true, avatarUrl: true, coins: true, selectedBadge: true },
    });
  }

  /** System coin grant (one-time welcome gift / admin). Notifies the user. */
  static async grantCoins(userId: string, amount: number, title: string, body?: string) {
    await adminPrisma.$transaction([
      adminPrisma.user.update({ where: { id: userId }, data: { coins: { increment: amount } } }),
      adminPrisma.notification.create({ data: { userId, type: 'system', title, body } }),
    ]);
  }

  /** Spend the badge's (rank-based) cost to unlock it. */
  static async redeemBadge(userId: string, badgeId: string) {
    if (!BADGE_IDS.includes(badgeId)) throw new Error('Invalid badge');
    const cost = BADGE_COSTS[badgeId] ?? BADGE_COST;
    const owned = await prisma.userBadge.findUnique({ where: { userId_badgeId: { userId, badgeId } } });
    if (owned) throw new Error('Badge already owned');
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { coins: true } });
    if (!user || user.coins < cost) throw new Error('Not enough coins');
    await prisma.$transaction([
      prisma.user.update({ where: { id: userId }, data: { coins: { decrement: cost } } }),
      prisma.userBadge.create({ data: { userId, badgeId } }),
    ]);
    return this.getWallet(userId);
  }

  /** Set (or clear with null) the badge shown on the profile; must be owned. */
  static async selectBadge(userId: string, badgeId: string | null) {
    if (badgeId) {
      if (!BADGE_IDS.includes(badgeId)) throw new Error('Invalid badge');
      const owned = await prisma.userBadge.findUnique({ where: { userId_badgeId: { userId, badgeId } } });
      if (!owned) throw new Error('Badge not owned');
    }
    await prisma.user.update({ where: { id: userId }, data: { selectedBadge: badgeId } });
    return this.getWallet(userId);
  }

  static async leaderboard(game: string) {
    const topScores = await prisma.gameScore.findMany({
      where: { game, user: { deletedAt: null } },
      orderBy: { bestScore: 'desc' },
      take: 10,
      include: {
        user: {
          select: {
            handle: true,
            displayName: true,
            avatarUrl: true
          }
        }
      }
    });

    return topScores.map(score => ({
      handle: score.user.handle,
      displayName: score.user.displayName,
      avatarUrl: score.user.avatarUrl,
      bestScore: score.bestScore,
      bestTile: score.bestTile
    }));
  }

  static async myScore(userId: string, game: string) {
    const score = await prisma.gameScore.findUnique({
      where: { userId_game: { userId, game } }
    });

    if (!score) {
      return { bestScore: 0, bestTile: 0, rank: null };
    }

    const higherScores = await prisma.gameScore.count({
      where: { game, user: { deletedAt: null }, bestScore: { gt: score.bestScore } }
    });

    return {
      bestScore: score.bestScore,
      bestTile: score.bestTile,
      rank: higherScores + 1
    };
  }
}
