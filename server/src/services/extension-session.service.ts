import { redis } from '../lib/redis';
import logger from '../lib/logger';

/**
 * Extension-session registry + revocation (Redis-backed, no schema change).
 *
 * Extension JWTs are stateless (7d), minted by GET /api/auth/extension-token.
 * To make them revocable we:
 *  1. Tag every extension token with a random `jti` at sign time.
 *  2. Track live sessions per user in a ZSET (`ext_sessions:<userId>`,
 *     score = issued-at ms, member = JSON{jti, iat, ua}) so Settings can list them.
 *  3. On revoke: remove from the ZSET and add a denylist key
 *     `revoked_ext:<jti>` that lives exactly as long as the token would have.
 *
 * Both backends share Redis, and both check the denylist when they see an
 * `tokenKind: 'extension'` JWT — so a revoked capture identity dies everywhere,
 * while normal web session cookies are untouched.
 */

const EXT_TTL_S = 7 * 24 * 3600; // must match the extension-token signing TTL
const REGISTRY_TTL_S = EXT_TTL_S + 24 * 3600; // outlive the longest-lived token

export interface ExtensionSession {
  jti: string;
  issuedAt: number; // epoch ms
  userAgent: string;
}

const registryKey = (userId: string) => `ext_sessions:${userId}`;
const denyKey = (jti: string) => `revoked_ext:${jti}`;

/** Record a freshly minted extension token so it can later be listed/revoked. */
export async function trackExtensionSession(userId: string, jti: string, userAgent = ''): Promise<void> {
  const member = JSON.stringify({ jti, iat: Date.now(), ua: String(userAgent).slice(0, 120) });
  try {
    await redis
      .multi()
      .zadd(registryKey(userId), Date.now(), member)
      .expire(registryKey(userId), REGISTRY_TTL_S)
      .exec();
  } catch (err) {
    // Registry failure must never block sign-in — worst case the session isn't listed.
    logger.warn({ err }, 'ext-session: failed to record session');
  }
}

function parseMember(member: string): ExtensionSession | null {
  try {
    const o = JSON.parse(member) as { jti?: string; iat?: number; ua?: string };
    if (!o.jti || typeof o.iat !== 'number') return null;
    return { jti: o.jti, issuedAt: o.iat, userAgent: o.ua ?? '' };
  } catch {
    return null;
  }
}

/** List the caller's live extension sessions (newest first). */
export async function listExtensionSessions(userId: string): Promise<ExtensionSession[]> {
  const members = await redis.zrevrange(registryKey(userId), 0, -1);
  return (members as string[])
    .map((m) => parseMember(String(m)))
    .filter((s): s is ExtensionSession => s !== null);
}

/**
 * Revoke one of the caller's extension tokens. Returns false if the jti does not
 * belong to this user (never let callers revoke arbitrary jtis).
 */
export async function revokeExtensionSession(userId: string, jti: string): Promise<boolean> {
  const members = (await redis.zrange(registryKey(userId), 0, -1)) as string[];
  const match = members.find((m) => parseMember(m)?.jti === jti);
  if (!match) return false;

  const session = parseMember(match);
  await redis.zrem(registryKey(userId), match);
  // Denylist for the remaining lifetime of the token (floor 60s so a clock-skewed
  // iat can't produce an instantly-expiring entry).
  const remainingS = session ? Math.max(60, Math.floor((session.issuedAt + EXT_TTL_S * 1000 - Date.now()) / 1000)) : EXT_TTL_S;
  await redis.set(denyKey(jti), '1', 'EX', remainingS);
  return true;
}

/** Revoke every extension session for the caller. */
export async function revokeAllExtensionSessions(userId: string): Promise<number> {
  const sessions = await listExtensionSessions(userId);
  for (const s of sessions) {
    await revokeExtensionSession(userId, s.jti);
  }
  await redis.del(registryKey(userId));
  return sessions.length;
}

/** Denylist check used by auth middleware on `tokenKind: 'extension'` tokens. */
export async function isExtensionTokenRevoked(jti?: string): Promise<boolean> {
  if (!jti) return false; // legacy token without jti → nothing to check
  try {
    return (await redis.exists(denyKey(jti))) === 1;
  } catch (err) {
    // Fail OPEN on Redis errors: availability beats forcing re-login storms.
    // (The rate limiters already document this trade-off per-route.)
    logger.warn({ err }, 'ext-session: denylist check failed; allowing');
    return false;
  }
}
