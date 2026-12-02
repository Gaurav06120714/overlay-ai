import { Router } from 'express';
import { AuthController } from '../controllers/auth.controller';
import { requireAuth } from '../middlewares/auth.middleware';
import { rateLimit } from '../middlewares/rateLimit.middleware';

const router = Router();

// Magic-link send is the abuse-prone endpoint (it sends email) — throttle hardest.
const emailLimit = rateLimit({ windowSec: 900, max: 5, keyPrefix: 'auth-email' }); // 5 / 15 min / IP
const authLimit = rateLimit({ windowSec: 60, max: 20, keyPrefix: 'auth' }); // 20 / min / IP
const refreshLimit = rateLimit({ windowSec: 60, max: 30, keyPrefix: 'auth-refresh' }); // 30 / min / IP

router.post('/github', authLimit, AuthController.githubCallback);
router.get('/github/mobile', authLimit, AuthController.mobileGithubCallback);
// Mobile OAuth handoff: trade the single-use code from the redirect for tokens.
router.post('/mobile/exchange', authLimit, AuthController.mobileExchange);
router.post('/google', authLimit, AuthController.googleCallback);
router.post('/dev', authLimit, AuthController.devLogin);
router.post('/email', emailLimit, AuthController.requestEmailLogin);
router.post('/email/verify', authLimit, AuthController.verifyEmailLogin);
router.post('/refresh', refreshLimit, AuthController.refresh);
router.post('/logout', requireAuth, AuthController.logout);
router.get('/me', requireAuth, AuthController.me);
// Extension token handoff — session cookie → long-lived JWT for the browser extension.
router.get('/extension-token', authLimit, requireAuth, AuthController.extensionToken);
// Overlay Mac app sign-in: signed-in page → single-use code → app trades it for its token.
router.post('/app/code', authLimit, requireAuth, AuthController.appCode);
router.post('/app/exchange', authLimit, AuthController.appExchange);
router.post('/mail/download', authLimit, requireAuth, AuthController.downloadMail);
// Extension-session management (Settings → "Extension sessions").
router.get('/extension/sessions', requireAuth, AuthController.listExtensionSessions);
router.delete('/extension/sessions', requireAuth, AuthController.revokeAllExtensionSessions);
router.delete('/extension/sessions/:jti', requireAuth, AuthController.revokeExtensionSession);

export default router;
