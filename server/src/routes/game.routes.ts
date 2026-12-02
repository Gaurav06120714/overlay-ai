import { Router } from 'express';
import { GameController } from '../controllers/game.controller';
import { requireAuth } from '../middlewares/auth.middleware';
import { rateLimit } from '../middlewares/rateLimit.middleware';

const router = Router();

// All game routes require auth
router.use(requireAuth);

const scoreLimiter = rateLimit({ windowSec: 60, max: 10, keyPrefix: 'game-score' });

router.get('/2048/me', GameController.myScore);
router.post('/2048/score', scoreLimiter, GameController.submitScore);
router.get('/2048/leaderboard', GameController.leaderboard);

// Coins + badges wallet.
router.get('/wallet', GameController.wallet);
router.post('/redeem', rateLimit({ windowSec: 60, max: 20, keyPrefix: 'game-redeem' }), GameController.redeem);
router.post('/select-badge', GameController.selectBadge);
// Send coins to a friend + coins leaderboard.
router.post('/send', rateLimit({ windowSec: 60, max: 20, keyPrefix: 'game-send' }), GameController.sendCoins);
router.get('/coins-leaderboard', GameController.coinsLeaderboard);
// Who's online right now (public presence list).
router.get('/online', GameController.onlineUsers);

export default router;
