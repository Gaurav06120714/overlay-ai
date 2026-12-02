import { Router } from 'express';
import { MessageController } from '../controllers/message.controller';
import { requireAuth } from '../middlewares/auth.middleware';
import { rateLimit } from '../middlewares/rateLimit.middleware';

const router = Router();

// Everything here is caller-scoped → auth required on all routes.
router.use(requireAuth);

const sendLimiter = rateLimit({ windowSec: 60, max: 30, keyPrefix: 'msg-send' });

router.get('/', MessageController.listConversations);
// NOTE: literal paths must be registered BEFORE '/:handle' or Express matches them as a handle.
router.get('/unread-count', MessageController.unreadCount);
// Image attachments (DMs). POST /attachment must precede POST /:handle.
router.post('/attachment', rateLimit({ windowSec: 60, max: 20, keyPrefix: 'msg-upload' }), MessageController.uploadAttachment);
router.get('/attachment/:id', MessageController.getAttachment);
router.get('/:handle', MessageController.getConversation);
router.post('/:handle', sendLimiter, MessageController.send);
// Typing indicator ping (short Redis TTL; the partner's poll reads it back).
router.post('/:handle/typing', rateLimit({ windowSec: 10, max: 20, keyPrefix: 'msg-typing' }), MessageController.typing);

export default router;
