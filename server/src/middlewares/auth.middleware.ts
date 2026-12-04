import { Request, Response, NextFunction } from 'express';
import { verifyToken, JwtPayload } from '../utils/jwt';
import { withRlsContext } from '../lib/rls-context';
import { isExtensionTokenRevoked } from '../services/extension-session.service';
import { isBanned } from '../lib/bans';
import prisma from '../lib/prisma';
import logger from '../lib/logger';
import { recordActivityDay } from '../console/telemetry';

// Throttled "last seen" heartbeat from authenticated API traffic → powers the
// admin live-users view for users who aren't on a socket-connected page. In-memory
// throttle (≤ 1 write/user/min) keeps it cheap; fire-and-forget so it never blocks.
const lastTouch = new Map<string, number>();
function touchLastSeen(userId: string, req?: Request): void {
  recordActivityDay(userId, req); // one row per person per day (deduped in memory) → DAU / retention
  const now = Date.now();
  if (now - (lastTouch.get(userId) ?? 0) < 60_000) return;
  lastTouch.set(userId, now);
  prisma.user.update({ where: { id: userId }, data: { lastSeenAt: new Date() } }).catch(() => {});
}

declare global {
  namespace Express {
    interface Request {
      user?: JwtPayload;
    }
  }
}

export const requireAuth = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  // 1. Prefer the HttpOnly access-token cookie (set by auth controller).
  // 2. Fall back to Authorization: Bearer header (for the browser extension and API clients).
  let token: string | undefined;

  if (req.cookies?.cv_access) {
    token = req.cookies.cv_access;
  } else {
    const authHeader = req.headers.authorization;
    if (authHeader?.startsWith('Bearer ')) {
      token = authHeader.split(' ')[1];
    }
  }

  if (!token) {
    res.status(401).json({ error: 'Unauthorized - Missing or invalid token' });
    return;
  }

  try {
    const decoded = verifyToken(token);
    // Revoked extension tokens die here too (Settings "revoke" / options sign-out).
    // Web session cookies carry no jti → check is a no-op for them.
    if (decoded.tokenKind === 'extension' && (await isExtensionTokenRevoked(decoded.jti))) {
      res.status(401).json({ error: 'Unauthorized - Session revoked' });
      return;
    }
    if (await isBanned(decoded.userId)) {
      res.status(403).json({ error: 'This account is suspended.' });
      return;
    }
    req.user = decoded;
    touchLastSeen(decoded.userId, req);
    // Run the rest of the request inside an RLS context so every Prisma
    // call automatically sets the PostgreSQL GUC for Row-Level Security.
    withRlsContext(decoded.userId, () => next());
  } catch (err) {
    logger.warn({ err }, 'Invalid or expired JWT token');
    res.status(401).json({ error: 'Unauthorized - Invalid token' });
  }
};

/**
 * Like requireAuth but never rejects: attaches req.user + RLS context when a
 * valid token is present, and continues anonymously otherwise. Used by public
 * endpoints that personalise their response for signed-in viewers
 * (e.g. `isFollowing` on public profiles).
 */
export const optionalAuth = (req: Request, _res: Response, next: NextFunction): void => {
  let token: string | undefined;

  if (req.cookies?.cv_access) {
    token = req.cookies.cv_access;
  } else {
    const authHeader = req.headers.authorization;
    if (authHeader?.startsWith('Bearer ')) {
      token = authHeader.split(' ')[1];
    }
  }

  if (!token) {
    next();
    return;
  }

  try {
    const decoded = verifyToken(token);
    req.user = decoded;
    withRlsContext(decoded.userId, () => next());
  } catch {
    // Invalid/expired token on a public route → treat as anonymous.
    next();
  }
};

