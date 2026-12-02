/**
 * RLS Context — AsyncLocalStorage-based per-request user context.
 *
 * The auth middleware calls `withRlsContext(userId, next)` so that every
 * downstream Prisma call can read the authenticated userId and set the
 * PostgreSQL GUC `app.current_user_id` for Row-Level Security.
 *
 * Background paths (BullMQ worker / cron scheduler) have no HTTP request:
 *   - sync.job.ts knows its per-job userId → wraps work in `withRlsContext`.
 *   - scheduler.ts legitimately scans connections across ALL users → wraps the
 *     scan in `withServiceContext('sync', …)` which sets the GUC
 *     `app.rls_service = 'sync'`, matched by a narrow SELECT-only policy.
 */
import { AsyncLocalStorage } from 'async_hooks';

interface RlsStore {
  userId?: string;
  service?: string;
}

export const rlsContext = new AsyncLocalStorage<RlsStore>();

/**
 * Run `fn` inside an async context that carries the authenticated userId.
 */
export function withRlsContext<T>(userId: string, fn: () => T): T {
  return rlsContext.run({ userId }, fn);
}

/**
 * Run `fn` inside a service-scoped context (cross-user background work).
 * The scope must match one of the narrow `service_*` policies in rls.sql.
 */
export function withServiceContext<T>(scope: 'sync', fn: () => T): T {
  return rlsContext.run({ service: scope }, fn);
}

/**
 * Read the current userId from the async context (returns undefined if not set,
 * e.g. for unauthenticated/public routes).
 */
export function getRlsUserId(): string | undefined {
  return rlsContext.getStore()?.userId;
}

/**
 * Read the active service scope, if any (e.g. the cron scheduler scan).
 */
export function getRlsService(): string | undefined {
  return rlsContext.getStore()?.service;
}
