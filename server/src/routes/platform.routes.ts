import { Router } from 'express';
import { PlatformController } from '../controllers/platform.controller';
import { requireAuth } from '../middlewares/auth.middleware';
import { rateLimit } from '../middlewares/rateLimit.middleware';

const router = Router();

router.use(requireAuth); // Protect all routes

// Verification hits the platform's live profile — cap it to avoid hammering
// their servers via a tight retry loop.
const verifyLimiter = rateLimit({ windowSec: 60, max: 10, keyPrefix: 'platform-verify' });

router.get('/', PlatformController.listConnections);
router.post('/connect', PlatformController.addConnection);
router.post('/:platform/verify/start', verifyLimiter, PlatformController.startVerify);
router.post('/:platform/verify/check', verifyLimiter, PlatformController.checkVerify);
router.post('/:platform/verify/extension', verifyLimiter, PlatformController.verifyExtension);
router.delete('/:platform', PlatformController.removeConnection);

export default router;
