import { Router } from 'express';
import { TournamentController } from '../controllers/tournament.controller';
import { TournamentBracketController } from '../controllers/tournament-bracket.controller';
import { requireAuth } from '../middlewares/auth.middleware';
import { rateLimit } from '../middlewares/rateLimit.middleware';

const router = Router();

router.use(requireAuth);

const writeLimiter = rateLimit({ windowSec: 60, max: 40, keyPrefix: 'tournament-write' });

router.get('/', TournamentController.list);
router.post('/', writeLimiter, TournamentController.create);
// NOTE: before '/:id' so "join" isn't matched as an id.
router.post('/join', writeLimiter, TournamentController.join);
router.get('/:id', TournamentController.get);
router.post('/:id/arenas', writeLimiter, TournamentController.addArena);
// ── Bracket engine (Phase 7) ──
router.post('/:id/start', writeLimiter, TournamentBracketController.start);
router.get('/:id/bracket', TournamentBracketController.bracket);
router.post('/:id/matches/:matchId/report', writeLimiter, TournamentBracketController.report);
router.delete('/:id', TournamentController.remove);

export default router;
