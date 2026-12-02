import { createApp } from './app';
import { startServer } from './server';
import logger from './lib/logger';
import { initSentry } from './lib/sentry';
import prisma, { adminPrisma } from './lib/prisma';
import { GameService } from './services/game.service';

// One-time welcome gift: 100,000 coins to a specific account, from the Overlay
// team, with a notification. Idempotent via a 'sys:gift-100k' UserBadge marker so
// it can never double-grant across restarts/deploys. Safe to remove after it fires.
const GIFT_HANDLE = '';
const GIFT_MARKER = 'sys:gift-100k';
async function grantWelcomeGift(): Promise<void> {
  try {
    const user = await prisma.user.findUnique({ where: { handle: GIFT_HANDLE }, select: { id: true } });
    if (!user) return;
    const already = await prisma.userBadge.findUnique({
      where: { userId_badgeId: { userId: user.id, badgeId: GIFT_MARKER } },
    });
    if (already) return;
    await adminPrisma.userBadge.create({ data: { userId: user.id, badgeId: GIFT_MARKER } });
    await GameService.grantCoins(
      user.id,
      100000,
      '🎁 100,000 coins from the Overlay team!',
      `A gift for you — spend them in the Badge Shop. http://localhost:3000/u/${GIFT_HANDLE}`,
    );
    logger.info(`Granted 100k welcome gift to @${GIFT_HANDLE}`);
  } catch (err) {
    logger.warn({ err }, 'welcome gift failed (non-fatal)');
  }
}

const main = async () => {
  try {
    await initSentry();
    const app = createApp();
    await startServer(app);
    void grantWelcomeGift();
  } catch (err) {
    logger.fatal(err, 'Failed to start server');
    process.exit(1);
  }
};

main();
