import { Router } from 'express';
import { AnalyticsController } from '../controllers/analytics.controller';
import { requireAuth, optionalAuth } from '../middlewares/auth.middleware';
import { rateLimit } from '../middlewares/rateLimit.middleware';

const router = Router();

// Tracking fires before sign-in too (e.g. pricing views), so it's optionalAuth +
// rate-limited to keep it from being abused as a counter-spammer.
const trackLimiter = rateLimit({ windowSec: 60, max: 60, keyPrefix: 'analytics-track' });
router.post('/track', trackLimiter, optionalAuth, AnalyticsController.track);

// Reading the aggregate funnel requires auth.
router.get('/funnel', requireAuth, AnalyticsController.funnel);

export default router;
