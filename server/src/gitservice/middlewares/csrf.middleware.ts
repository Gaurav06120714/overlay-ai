import type { Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import { ForbiddenError } from '../utils/errors';

/**
 * Double Submit Cookie CSRF Middleware (port of web-backend's csrf.middleware).
 *
 * git-service authenticates web users via the same HttpOnly `cv_access` cookie as
 * web-backend (the frontend proxies /gitapi/* to this service, forwarding cookies).
 * A cookie-authenticated browser will attach that cookie to ANY cross-site POST a
 * malicious page triggers — so state-mutating requests must prove the call came
 * from our own first-party JS by echoing the non-httpOnly `csrf-token` cookie in
 * the `X-CSRF-Token` header (a cross-site attacker can read neither).
 *
 * Exemptions:
 *  - Non-mutating methods (GET/HEAD/OPTIONS) — no state change, nothing to forge.
 *  - Bearer-token requests (browser extension, API clients) — CSRF only applies
 *    to cookie-based auth; `/api/ingest` is Bearer-only (requireExtensionAuth).
 *  - There are no pre-auth mutating routes here (unlike web-backend's /api/auth),
 *    so no path exemptions are needed.
 */
export function csrfMiddleware(req: Request, _res: Response, next: NextFunction): void {
  // 1. Seed a token for first-time visitors (frontend JS reads it from the cookie
  //    to build the header on subsequent mutating calls).
  let token = req.cookies?.['csrf-token'];
  if (!token) {
    token = crypto.randomBytes(32).toString('hex');
    // Not HttpOnly by design — the frontend must read it to echo the header.
    _res.cookie('csrf-token', token, {
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
    });
  }

  // 2. Enforce header==cookie on mutating, cookie-authenticated requests.
  const mutatingMethods = ['POST', 'PUT', 'PATCH', 'DELETE'];
  const isBearerAuth = req.headers.authorization?.startsWith('Bearer ');

  if (!isBearerAuth && mutatingMethods.includes(req.method)) {
    const headerToken = req.headers['x-csrf-token'];
    if (typeof headerToken !== 'string' || headerToken.length === 0 || headerToken !== token) {
      next(new ForbiddenError('Invalid or missing CSRF token'));
      return;
    }
  }

  next();
}
