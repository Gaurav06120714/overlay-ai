import { Router } from 'express';
import { RoadmapController } from '../controllers/roadmap.controller';
import { requireAuth } from '../middlewares/auth.middleware';
import { rateLimit } from '../middlewares/rateLimit.middleware';

const router = Router();

router.use(requireAuth);

router.get('/', RoadmapController.overview);
router.post('/profile', RoadmapController.setProfile);
router.get('/sheet/:level', RoadmapController.sheet);
router.get('/sheets', RoadmapController.sheets);
router.post('/progress', RoadmapController.progress);
router.get('/gate/:level', RoadmapController.gate);
// Gate submission runs code on the judge — same limiter budget as /judge/run.
router.post('/gate/:level', rateLimit({ windowSec: 60, max: 15, keyPrefix: 'roadmap-gate' }), RoadmapController.submitGate);

export default router;
