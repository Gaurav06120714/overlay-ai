import { Router } from 'express';
import { JudgeController } from '../controllers/judge.controller';
import { requireAuth } from '../middlewares/auth.middleware';
import { rateLimit } from '../middlewares/rateLimit.middleware';

const router = Router();

router.use(requireAuth);

const runLimiter = rateLimit({ windowSec: 60, max: 30, keyPrefix: 'judge-run' });

router.get('/status', JudgeController.status);
router.post('/run', runLimiter, JudgeController.run);

export default router;
