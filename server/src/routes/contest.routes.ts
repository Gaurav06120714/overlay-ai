import { Router } from 'express';
import { ContestController } from '../controllers/contest.controller';
import { OfficialContestController } from '../controllers/official-contest.controller';
import { requireAuth } from '../middlewares/auth.middleware';
import { rateLimit } from '../middlewares/rateLimit.middleware';

const router = Router();

// All contest routes are caller-scoped → auth required.
router.use(requireAuth);

// Guard the mutating create/add paths against abuse.
const writeLimiter = rateLimit({ windowSec: 60, max: 40, keyPrefix: 'contest-write' });
// Submissions get a tighter limit than plain writes (they trigger judging).
const submitLimiter = rateLimit({ windowSec: 60, max: 30, keyPrefix: 'contest-submit' });

router.get('/', ContestController.list);
router.post('/', writeLimiter, ContestController.create);
// NOTE: before '/:id' so "join"/"official" aren't matched as an id.
router.post('/join', writeLimiter, ContestController.join);

// ── Official (scheduled/judged) contests (Phase 2/5) ──
// Static paths first so they aren't captured by '/:id'.
router.post('/official', writeLimiter, OfficialContestController.create);
router.get('/history', OfficialContestController.history);
router.get('/rating', OfficialContestController.ratingHistory);
router.get('/performance', OfficialContestController.performance);
router.post('/:id/register', writeLimiter, OfficialContestController.register);
router.post('/:id/submit', submitLimiter, OfficialContestController.submit);
router.get('/:id/standings', OfficialContestController.standings);
router.get('/:id/results', OfficialContestController.results);
router.get('/:id/problems', OfficialContestController.problems);
router.get('/:id/my-submissions', OfficialContestController.mySubmissions);
// AI hints (Phase 9) — gated by the contest's aiConfig; and admin anti-cheat review.
router.post('/:id/hint', submitLimiter, OfficialContestController.hint);
router.get('/:id/anticheat', OfficialContestController.anticheat);
router.post('/:id/anticheat/action', writeLimiter, OfficialContestController.anticheatAction);
router.get('/:id/analytics', OfficialContestController.analytics);

router.get('/:id', ContestController.get);
router.patch('/:id', ContestController.update);
router.delete('/:id', ContestController.remove);
router.post('/:id/problems', writeLimiter, ContestController.addProblem);
router.delete('/:id/problems/:problemId', ContestController.removeProblem);

export default router;
