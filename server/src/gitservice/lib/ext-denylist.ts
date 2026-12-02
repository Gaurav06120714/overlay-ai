import { redis } from './redis';
import logger from './logger';

/**
 * Extension-token denylist check (mirror of web-backend's extension-session.service).
 *
 * web-backend mints extension JWTs tagged with a `jti` and registers them in Redis.
 * When a user revokes a session (Settings → Extension sessions, or the options-page
 * sign-out), it writes `revoked_ext:<jti>` with a TTL equal to the token's remaining
 * lifetime. git-service shares the same Redis, so this side only needs to READ the
 * denylist — keeping the two services in sync without any cross-service calls.
 */

const denyKey = (jti: string) => `revoked_ext:${jti}`;

export async function isExtensionTokenRevoked(jti?: string): Promise<boolean> {
  if (!jti) return false; // legacy token without jti → nothing to check
  try {
    return (await redis.exists(denyKey(jti))) === 1;
  } catch (err) {
    // Fail OPEN: availability beats forcing re-login storms during a Redis blip.
    logger.warn({ err }, 'ext-session: denylist check failed; allowing');
    return false;
  }
}
