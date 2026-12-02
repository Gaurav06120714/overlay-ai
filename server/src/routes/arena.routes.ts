import { Router } from 'express';
import { ArenaController } from '../controllers/arena.controller';
import { MatchmakingController } from '../controllers/matchmaking.controller';
import { requireAuth } from '../middlewares/auth.middleware';
import { rateLimit } from '../middlewares/rateLimit.middleware';

const router = Router();

// All arena routes are caller-scoped → auth required.
router.use(requireAuth);

// Guard the mutating create/join/start paths against abuse.
const writeLimiter = rateLimit({ windowSec: 60, max: 40, keyPrefix: 'arena-write' });

router.get('/', ArenaController.list);
router.post('/', writeLimiter, ArenaController.create);
// NOTE: before '/:id' so "join"/"matchmaking" aren't matched as an id.
router.post('/join', writeLimiter, ArenaController.join);

// ── Matchmaking (Phase 6) ──
router.post('/matchmaking/join', writeLimiter, MatchmakingController.join);
router.post('/matchmaking/leave', MatchmakingController.leave);
router.get('/matchmaking/status', MatchmakingController.status);
router.get('/:id/anticheat', MatchmakingController.anticheat);
router.get('/:id', ArenaController.get);
router.post('/:id/start', writeLimiter, ArenaController.start);
router.post('/:id/end', writeLimiter, ArenaController.end);
router.post('/:id/leave', ArenaController.leave);
// Extension overlay reports progress/solves from the real platform page (rate-limited).
router.post('/:id/report', rateLimit({ windowSec: 10, max: 30, keyPrefix: 'arena-report' }), ArenaController.report);
router.delete('/:id', ArenaController.remove);

export default router;
