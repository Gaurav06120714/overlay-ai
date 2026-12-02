import { Router } from 'express';
import { AiController } from '../controllers/ai.controller';
import { requireAuth } from '../middlewares/auth.middleware';
import { rateLimit } from '../middlewares/rateLimit.middleware';

const router = Router();

// Auth required — AI calls cost money and must be attributable to a user.
router.use(requireAuth);

// Tight limits: prevent hint-farming / classifier abuse.
const hintLimiter = rateLimit({ windowSec: 60, max: 20, keyPrefix: 'ai-hint' });
const classifyLimiter = rateLimit({ windowSec: 60, max: 60, keyPrefix: 'ai-classify' });

router.post('/hint', hintLimiter, AiController.hint);
router.post('/analyze', hintLimiter, AiController.analyze);
router.post('/explain', hintLimiter, AiController.explain);
router.post('/tags', classifyLimiter, AiController.tags);
router.post('/classify', classifyLimiter, AiController.classify);
// Personalised "what to solve next" — cheap (mock heuristic or one short completion).
router.get('/recommend', hintLimiter, AiController.recommend);

export default router;
