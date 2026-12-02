import { Router } from 'express';
import syncRoutes from './sync.routes';
import ingestRoutes from './ingest.routes';
import repoRoutes from './repo.routes';
import problemRoutes from './problem.routes';
import healthRoutes from './health.routes';
import { requireAuth } from '../middlewares/auth.middleware';

const router = Router();

// Diagnostic: does git-service accept the SAME user JWT web-backend issues?
// Open https://<app>/gitapi/auth-check while signed in:
//   200 { ok: true, userId }  → JWT_SECRET matches web-backend → sync will work.
//   401 Unauthorized          → JWT_SECRET is MISMATCHED between the two services.
router.get('/auth-check', requireAuth, (req, res) => {
  res.json({ ok: true, service: 'git-service', userId: (req as { user?: { userId?: string } }).user?.userId ?? null });
});

// Mounted under /api in app.ts.
router.use('/sync', syncRoutes);
router.use('/ingest', ingestRoutes);
router.use('/repos', repoRoutes);
router.use('/problems', problemRoutes);

export default router;
export { healthRoutes };
