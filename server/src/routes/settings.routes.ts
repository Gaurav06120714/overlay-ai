import { Router } from 'express';
import { SettingsController } from '../controllers/settings.controller';
import { requireAuth } from '../middlewares/auth.middleware';
import { rateLimit } from '../middlewares/rateLimit.middleware';

const router = Router();

router.use(requireAuth);

router.get('/', SettingsController.getSettings);
router.patch('/', SettingsController.updateSettings);
router.post('/avatar', rateLimit({ windowSec: 60, max: 10, keyPrefix: 'avatar-upload' }), SettingsController.uploadAvatar);
router.get('/export', SettingsController.exportData);
router.delete('/account', SettingsController.deleteAccount);

export default router;
