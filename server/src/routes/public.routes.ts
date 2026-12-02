import { Router } from 'express';
import { PublicController } from '../controllers/public.controller';
import { optionalAuth } from '../middlewares/auth.middleware';

const router = Router();

// Public avatar bytes — MUST be registered before '/:handle' or Express matches
// "avatar" as a profile handle. No auth: avatars are public by design.
router.get('/avatar/:id', PublicController.getAvatar);

// Publicly accessible; optionalAuth personalises the response (isFollowing)
// for signed-in viewers without requiring a token.
router.get('/:handle', optionalAuth, PublicController.getProfile);

export default router;
