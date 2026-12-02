import { env } from '../config/env';
import logger from './logger';

// Env-gated error reporting. With no SENTRY_DSN this is a complete no-op, so the
// app runs identically in dev/CI; set SENTRY_DSN in prod to start reporting.
//
// @sentry/node is imported LAZILY (dynamic import inside init): its OpenTelemetry
// hooks dead-lock the module loader under tsx/Node 24 when imported eagerly,
// hanging the whole service at boot with zero output.
type SentryModule = typeof import('@sentry/node');
let sentry: SentryModule | null = null;
let enabled = false;

export async function initSentry(): Promise<void> {
  if (!env.SENTRY_DSN) return;
  try {
    sentry = await import('@sentry/node');
    sentry.init({
      dsn: env.SENTRY_DSN,
      environment: env.NODE_ENV,
      tracesSampleRate: 0.1,
    });
    enabled = true;
    logger.info('Sentry error reporting enabled');
  } catch (err) {
    logger.warn({ err }, 'Sentry failed to initialise — continuing without it');
  }
}

/** Report an exception if Sentry is configured; safe no-op otherwise. */
export function captureException(err: unknown): void {
  if (enabled && sentry) sentry.captureException(err);
}
