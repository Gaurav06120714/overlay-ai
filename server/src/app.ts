import express, { Application, Request, Response, NextFunction } from 'express';
import { createApp as createGitApp } from './gitservice/app';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import pinoHttp from 'pino-http';
import logger from './lib/logger';
import prisma from './lib/prisma';
import { env } from './config/env';
import authRoutes from './routes/auth.routes';
import platformRoutes from './routes/platform.routes';
import statsRoutes from './routes/stats.routes';
import publicRoutes from './routes/public.routes';
import githubRepoRoutes from './routes/githubRepo.routes';
import notificationRoutes from './routes/notification.routes';
import settingsRoutes from './routes/settings.routes';
import followRoutes from './routes/follow.routes';
import messageRoutes from './routes/message.routes';
import contestRoutes from './routes/contest.routes';
import arenaRoutes from './routes/arena.routes';
import tournamentRoutes from './routes/tournament.routes';
import aiRoutes from './routes/ai.routes';
import judgeRoutes from './routes/judge.routes';
import roadmapRoutes from './routes/roadmap.routes';
import interviewRoutes from './routes/interview.routes';
import studyroomRoutes from './routes/studyroom.routes';
import gameRoutes from './routes/game.routes';
import analyticsRoutes from './routes/analytics.routes';
import adminRoutes from './routes/admin.routes';
import communityRoutes from './console/community.routes';
import { metricsCollector } from './console/requestMetrics';
import { maintenanceGate } from './console/maintenance';
import { csrfMiddleware } from './middlewares/csrf.middleware';
import { globalRateLimit } from './middlewares/rateLimit.middleware';
import { metricsMiddleware, metricsHandler } from './lib/metrics';
import { captureException } from './lib/sentry';
import { openapiSpec } from './docs/openapi';
import { randomUUID } from 'crypto';
import { webProxy } from './lib/webProxy';
// Admin is a standalone app (see /admin/) running on its own port — no longer mounted here.

export const createApp = (): Application => {
  const app = express();

  // Behind Render's edge + the frontend same-origin proxy, so trust exactly one
  // upstream hop. Without this, req.ip is the shared proxy address for every
  // client and the per-IP rate limiter (auth/magic-link) becomes a single global
  // bucket — either over-blocking everyone or failing to isolate an abuser.
  // `1` (not `true`) so a client can't spoof X-Forwarded-For to forge its IP.
  app.set('trust proxy', 1);
  app.disable('x-powered-by'); // don't advertise the server software

  // One-service deploy: pages and assets go straight to the website (before helmet/body parsing, which are
  // for the API only and would change the website's headers and swallow request bodies).
  if (env.WEB_INTERNAL_URL) app.use(webProxy(env.WEB_INTERNAL_URL));

  // Security Middlewares
  app.use(helmet());
  app.use(cors({
    // Deployed frontend origin comes from CORS_ORIGIN (comma-separated allowed for
    // multiple, e.g. the frontend + admin). Falls back to the local dev origin.
    origin: env.CORS_ORIGIN
      ? env.CORS_ORIGIN.split(',').map((o) => o.trim())
      : (env.NODE_ENV === 'production' ? 'https://overlayai.dev' : 'http://localhost:3000'),
    credentials: true,
  }));

  // Body parsing
  app.use(express.json({ limit: '14mb' })); // room for base64 image uploads up to 10MB (DM attachments + avatars); routes still validate + cap size
  app.use(cookieParser());

  // Anti-CSRF Token Middleware (Double Submit Cookie)
  app.use(csrfMiddleware);

  // Expose endpoint for frontend to explicitly fetch/initialize the CSRF token if needed
  app.get('/api/csrf-token', (req: Request, res: Response) => {
    res.json({ status: 'ok', csrfToken: req.cookies['csrf-token'] });
  });

  // Logging — correlate every log line with a request id. Reuse an inbound
  // X-Request-Id (e.g. from the frontend proxy) or mint a UUID, and echo it back
  // on the response so a request can be traced across services.
  app.use(
    pinoHttp({
      logger,
      genReqId: (req, res) => {
        const inbound = req.headers['x-request-id'];
        const id = (Array.isArray(inbound) ? inbound[0] : inbound) || randomUUID();
        res.setHeader('x-request-id', id);
        return id;
      },
    }),
  );

  // Metrics — record request duration/status, expose Prometheus scrape endpoint.
  app.use(metricsMiddleware);
  app.use(metricsCollector); // per-minute API metrics for admin → Infrastructure
  app.get('/api/metrics', metricsHandler);

  // Health check (keep-alive target for UptimeRobot — prevents Render free-tier sleep).
  app.get('/api/health', (req: Request, res: Response) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  // Machine-readable API description (hand-authored core spec; full generation deferred).
  app.get('/api/openapi.json', (_req: Request, res: Response) => {
    res.json(openapiSpec);
  });

  // DB health: exercises the database connection so a keep-alive ping also keeps the
  // Postgres connection pool warm. Returns 503 if the DB is unreachable (so a monitor alerts).
  app.get('/api/health/db', async (_req: Request, res: Response) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      res.json({ status: 'ok', db: 'up', timestamp: new Date().toISOString() });
    } catch {
      res.status(503).json({ status: 'error', db: 'down' });
    }
  });

  // Global per-IP baseline limiter — DDoS/abuse backstop across ALL routes below
  // (health/metrics above are already handled and excluded). Per-route limiters add
  // tighter caps on sensitive endpoints on top of this.
  app.use(globalRateLimit({ windowSec: 60, max: 300 }));

  app.use(maintenanceGate);

  // Routes
  app.use('/api/auth', authRoutes);
  app.use('/api/platforms', platformRoutes);
  app.use('/api/stats', statsRoutes);
  app.use('/api/public', publicRoutes);
  app.use('/api/github-repos', githubRepoRoutes);
  app.use('/api/notifications', notificationRoutes);
  app.use('/api/settings', settingsRoutes);
  app.use('/api/users', followRoutes);
  app.use('/api/messages', messageRoutes);
  app.use('/api/contests', contestRoutes);
  app.use('/api/arenas', arenaRoutes);
  app.use('/api/tournaments', tournamentRoutes);
  app.use('/api/ai', aiRoutes);
  app.use('/api/judge', judgeRoutes);
  app.use('/api/roadmap', roadmapRoutes);
  app.use('/api/interviews', interviewRoutes);
  app.use('/api/rooms', studyroomRoutes);
  app.use('/api/games', gameRoutes);
  app.use('/api/analytics', analyticsRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api', communityRoutes); // /telemetry, /config, /support, /feedback, /referrals, /coupons

  // Folded-in git-service (GitHub sync, "Path B"): its entire sub-app is mounted
  // under /gitapi so the whole product runs as ONE backend service (leaner free-tier
  // deploy). Its routes live at /gitapi/api/*, its health at /gitapi/.
  app.use('/gitapi', createGitApp());

  // Unknown API address: a JSON 404 like every other API answer (not Express's HTML page).
  app.use('/api', (_req: Request, res: Response) => { res.status(404).json({ error: 'Not found' }); });

  // Global Error Handler — never leak internal details to the client
  app.use((err: any, req: Request, res: Response, next: NextFunction) => {
    captureException(err); // reported to Sentry when SENTRY_DSN is configured
    logger.error(err);
    res.status(err.status || 500).json({
      error: {
        message: 'Internal server error',
      }
    });
  });

  return app;
};
