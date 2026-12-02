import express, { type Application } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import pinoHttp from 'pino-http';
import logger from './lib/logger';
import { env } from './config/env';
import { requestId } from './middlewares/requestId.middleware';
import { globalRateLimit } from './middlewares/rateLimit.middleware';
import { csrfMiddleware } from './middlewares/csrf.middleware';
import { errorHandler, notFoundHandler } from './middlewares/error.middleware';
import apiRoutes, { healthRoutes } from './routes';

export function createApp(): Application {
  const app = express();

  app.set('trust proxy', 1);
  app.use(helmet());
  app.use(
    cors({
      origin: env.CORS_ORIGIN,
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());
  app.use(requestId);
  app.use(pinoHttp({ logger, genReqId: (req) => (req as any).id }));

  // (Metrics handled by the host web-backend at /api/metrics — avoid duplicate
  // prom-client registration when this sub-app is folded in.)

  // Health (unauthenticated, unprefixed).
  app.use('/', healthRoutes);

  // CSRF (double-submit cookie) for cookie-authenticated mutating requests — the
  // frontend proxies /gitapi/* here with cookies forwarded, so a cross-site POST
  // would otherwise ride the session. Bearer-authenticated calls (extension) are
  // exempt inside the middleware; health/metrics below are GET-only.
  app.use('/api', csrfMiddleware);

  // Global per-IP baseline limiter — DDoS/abuse backstop across all /api routes
  // (health/metrics above are excluded). Per-route limiters add tighter caps.
  app.use('/api', globalRateLimit({ windowSec: 60, max: 300 }));

  // API.
  app.use('/api', apiRoutes);

  // 404 + error handler last.
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
