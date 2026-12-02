import { PrismaClient } from '@prisma/client';
import { isProd } from '../config/env';
import { getRlsUserId, getRlsService } from './rls-context';
import logger from './logger';

/**
 * Prisma client with Row-Level Security (RLS) support.
 *
 * Uses Prisma's `$use` middleware to inject GUCs before every database
 * operation when an RLS context exists:
 *   - `app.current_user_id` — authenticated user (per-request / per-job).
 *   - `app.rls_service`     — service scope for cross-user background scans
 *                             (matched by narrow `service_*` policies).
 *
 * The GUCs are set at the session level (`SET` without LOCAL) because Prisma
 * operations don't share a transaction scope with the middleware hook.
 * We reset them after the query to prevent leaking between requests on the
 * same pooled connection.
 */
const basePrisma = new PrismaClient({
  log: isProd ? ['error'] : ['query', 'info', 'warn', 'error'],
});

function escapeGuc(value: string): string {
  return value.replace(/'/g, "''");
}

const prisma = basePrisma.$extends({
  query: {
    $allModels: {
      async $allOperations({ args, query }) {
        const userId = getRlsUserId();
        const service = getRlsService();
        if (userId || service) {
          const stmts: string[] = [];
          if (userId) stmts.push(`set_config('app.current_user_id', '${escapeGuc(userId)}', true)`);
          else stmts.push(`set_config('app.current_user_id', '', true)`);
          if (service) stmts.push(`set_config('app.rls_service', '${escapeGuc(service)}', true)`);
          else stmts.push(`set_config('app.rls_service', '', true)`);
          const [, result] = await basePrisma.$transaction([
            basePrisma.$executeRawUnsafe(`SELECT ${stmts.join(', ')}`),
            query(args),
          ]);
          return result;
        }
        return query(args);
      },
    },
  },
}) as unknown as PrismaClient;

export default prisma;

declare global {
  var prisma: undefined | PrismaClient;
}

if (!isProd) globalThis.prisma = prisma;
