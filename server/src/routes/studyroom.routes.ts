import { Router } from 'express';
import { StudyRoomController } from '../controllers/studyroom.controller';
import { requireAuth } from '../middlewares/auth.middleware';
import { rateLimit } from '../middlewares/rateLimit.middleware';

const router = Router();

// All study room routes require authentication.
router.use(requireAuth);

// Guard mutation endpoints against abuse.
const writeLimiter = rateLimit({ windowSec: 60, max: 30, keyPrefix: 'room-write' });
const joinLimiter = rateLimit({ windowSec: 60, max: 10, keyPrefix: 'room-join' });

router.get('/', StudyRoomController.list);
router.post('/', writeLimiter, StudyRoomController.create);
// NOTE: before '/:id' so "join" isn't matched as an id.
router.post('/join', joinLimiter, StudyRoomController.join);
router.get('/:id', StudyRoomController.get);
router.patch('/:id', writeLimiter, StudyRoomController.update);
router.delete('/:id', StudyRoomController.remove);
router.post('/:id/leave', StudyRoomController.leave);
router.post('/:id/kick', writeLimiter, StudyRoomController.kick);
router.post('/:id/transfer', writeLimiter, StudyRoomController.transfer);
router.post('/:id/regenerate-code', writeLimiter, StudyRoomController.regenerateCode);
router.get('/:id/messages', StudyRoomController.getMessages);
router.post('/:id/voice-token', StudyRoomController.getVoiceToken);

export default router;
