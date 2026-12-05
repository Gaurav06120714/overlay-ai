import { Request, Response } from 'express';
import crypto from 'crypto';
import { AuthService, AuthResult } from '../services/auth.service';
import {
  trackExtensionSession,
  listExtensionSessions as listExtSessions,
  revokeExtensionSession as revokeExtSession,
  revokeAllExtensionSessions as revokeAllExtSessions,
} from '../services/extension-session.service';
import { env } from '../config/env';
import logger from '../lib/logger';
import { signToken } from '../utils/jwt';
import { sendOnce } from '../services/lifecycleMail.service';
import { redis } from '../lib/redis';
import prisma from '../lib/prisma';
import { expireGiftIfDue } from '../services/plan.service';

// Short-lived, single-use handoff codes for the mobile OAuth flow. The tokens are
// stashed in Redis under a random code and returned only via an authenticated POST
// exchange — so access/refresh tokens never travel in a redirect URL (which leaks
// into server/proxy logs and browser history).
const MOBILE_EXCHANGE_PREFIX = 'mobile-exchange:';
const MOBILE_EXCHANGE_TTL_SEC = 120;
const APP_EXCHANGE_PREFIX = 'app-exchange:';

const REFRESH_COOKIE = 'cv_refresh';
const SIGNED_IN_HINT = 'cv_in'; // readable, no secret: tells pages "there is a session" (see setRefreshCookie)
const ACCESS_COOKIE = 'cv_access';
const REFRESH_COOKIE_MAX_AGE = 30 * 24 * 60 * 60 * 1000; // 30 days — long "stay signed in"
const ACCESS_COOKIE_MAX_AGE = 7 * 24 * 60 * 60 * 1000; // 7 days (matches the access JWT)

// Cross-site hosting (frontend + backend on different sites, e.g. app.fly.dev vs api.fly.dev)
// needs SameSite=None + Secure so the session cookie survives cross-origin requests.
const CROSS_SITE = env.CROSS_SITE_COOKIES === 'true';
const COOKIE_SECURE = env.NODE_ENV === 'production' || CROSS_SITE;
const COOKIE_SAMESITE: 'strict' | 'lax' | 'none' = CROSS_SITE
  ? 'none'
  : env.NODE_ENV === 'production'
    ? 'strict'
    : 'lax';

// COOKIE_DOMAIN (e.g. ".overlayai.dev") shares the session with subdomains such as admin.overlayai.dev.
const COOKIE_DOMAIN = env.COOKIE_DOMAIN || undefined;
const base = (path: string, domain?: string) => ({ httpOnly: true, secure: COOKIE_SECURE, sameSite: COOKIE_SAMESITE, path, ...(domain ? { domain } : {}) });

/** Clears every place an older version may have left this cookie (other paths, host-only). */
function clearAll(res: Response, name: string, legacyPath: string): void {
  res.clearCookie(name, base(legacyPath));
  res.clearCookie(name, base('/'));
  if (COOKIE_DOMAIN) res.clearCookie(name, base('/', COOKIE_DOMAIN));
}

/** Set the refresh-token HttpOnly cookie on the response. */
function setRefreshCookie(res: Response, refreshToken: string): void {
  res.clearCookie(REFRESH_COOKIE, base('/api/auth'));
  if (COOKIE_DOMAIN) res.clearCookie(REFRESH_COOKIE, base('/')); // a host-only copy would shadow the shared one
  // path '/': sent to all endpoints including /gitapi
  res.cookie(REFRESH_COOKIE, refreshToken, { ...base('/', COOKIE_DOMAIN), maxAge: REFRESH_COOKIE_MAX_AGE });
  // A readable "signed in" hint (no secret in it): pages skip the "who am I?" call for signed-out visitors,
  // which would otherwise answer 401 and show up as an error in their browser console.
  res.cookie(SIGNED_IN_HINT, '1', { ...base('/', COOKIE_DOMAIN), httpOnly: false, maxAge: REFRESH_COOKIE_MAX_AGE });
}

/** Clear the refresh-token cookie (and the signed-in hint with it). */
function clearRefreshCookie(res: Response): void {
  clearAll(res, REFRESH_COOKIE, '/api/auth');
  res.clearCookie(SIGNED_IN_HINT, { ...base('/', COOKIE_DOMAIN), httpOnly: false });
}

/** Set the access-token HttpOnly cookie on the response. */
function setAccessCookie(res: Response, accessToken: string): void {
  res.clearCookie(ACCESS_COOKIE, base('/api'));
  if (COOKIE_DOMAIN) res.clearCookie(ACCESS_COOKIE, base('/'));
  res.cookie(ACCESS_COOKIE, accessToken, { ...base('/', COOKIE_DOMAIN), maxAge: ACCESS_COOKIE_MAX_AGE });
}

/** Clear the access-token cookie. */
function clearAccessCookie(res: Response): void {
  clearAll(res, ACCESS_COOKIE, '/api');
}

/** Build the JSON response body (access token + user, never the refresh token). */
function buildAuthResponse(result: AuthResult) {
  return {
    accessToken: result.accessToken,
    user: result.user,
  };
}

export class AuthController {
  static async githubCallback(req: Request, res: Response): Promise<void> {
    try {
      const { code } = req.body;

      if (!code || typeof code !== 'string') {
        res.status(400).json({ error: 'Authorization code is required' });
        return;
      }

      const result = await AuthService.authenticateWithGitHub(code, req);

      setRefreshCookie(res, result.refreshToken);
      setAccessCookie(res, result.accessToken);
      res.json(buildAuthResponse(result));
    } catch (error: any) {
      logger.error(error, 'Auth Controller Error');
      res.status(500).json({ error: 'Internal server error during authentication' });
    }
  }

  /**
   * Mobile GitHub OAuth handoff. The mobile app opens the GitHub OAuth page in the
   * system browser. GitHub redirects to this endpoint (via a GET request, so we read
   * the code from query params). We authenticate, and then redirect the browser back
   * to the native app using the custom URI scheme `overlay://auth`.
   */
  static async mobileGithubCallback(req: Request, res: Response): Promise<void> {
    try {
      const code = req.query.code;
      if (!code || typeof code !== 'string') {
        res.status(400).send('Authorization code is required');
        return;
      }

      // Mobile callback is different — we must process it here directly
      const result = await AuthService.authenticateWithGitHub(code, req);

      setRefreshCookie(res, result.refreshToken);
      setAccessCookie(res, result.accessToken);

      // Never put tokens in the redirect URL. Hand back a single-use code the app
      // exchanges for tokens over POST (see mobileExchange). The code maps to the
      // tokens in Redis for a couple of minutes and is deleted on first use.
      const exchangeCode = crypto.randomBytes(32).toString('hex');
      await redis.set(
        `${MOBILE_EXCHANGE_PREFIX}${exchangeCode}`,
        JSON.stringify({ accessToken: result.accessToken, refreshToken: result.refreshToken }),
        'EX',
        MOBILE_EXCHANGE_TTL_SEC,
      );

      const redirectUri = `overlay://auth?code=${encodeURIComponent(exchangeCode)}`;
      res.redirect(302, redirectUri);
    } catch (error: any) {
      logger.error(error, 'Mobile Auth Controller Error');
      res.status(500).send('Internal server error during authentication');
    }
  }

  /**
   * POST /api/auth/mobile/exchange
   * Trade a single-use handoff code (from mobileGithubCallback) for the tokens.
   * The code is deleted atomically on first read, so it can be used exactly once.
   */
  static async mobileExchange(req: Request, res: Response): Promise<void> {
    try {
      const { code } = req.body;
      if (!code || typeof code !== 'string') {
        res.status(400).json({ error: 'Exchange code is required' });
        return;
      }

      const key = `${MOBILE_EXCHANGE_PREFIX}${code}`;
      // Fetch + delete atomically (MULTI/EXEC) so a code can never be replayed.
      // Portable across Redis versions (GETDEL needs 6.2+ / ioredis command support).
      const execResult = await redis.multi().get(key).del(key).exec();
      const raw = execResult?.[0]?.[1] as string | null | undefined;
      if (!raw) {
        res.status(400).json({ error: 'Invalid or expired code' });
        return;
      }

      const { accessToken, refreshToken } = JSON.parse(raw) as {
        accessToken: string;
        refreshToken: string;
      };

      setRefreshCookie(res, refreshToken);
      setAccessCookie(res, accessToken);
      res.json({ accessToken, refreshToken });
    } catch (error: any) {
      logger.error(error, 'Mobile Auth Exchange Error');
      res.status(500).json({ error: 'Internal server error during authentication' });
    }
  }

  static async googleCallback(req: Request, res: Response): Promise<void> {
    try {
      const { code, redirectUri, credential } = req.body;
      const hasCode = typeof code === 'string' && code && typeof redirectUri === 'string' && redirectUri;
      if (!hasCode && (typeof credential !== 'string' || !credential)) {
        res.status(400).json({ error: 'A Google credential, or an authorization code and redirectUri, is required' });
        return;
      }

      const result = await AuthService.authenticateWithGoogle(code, redirectUri, req, hasCode ? undefined : credential);
      AuthService.recordAuth(result.user.id, 'login', req, { method: 'google', app: 'web' });

      setRefreshCookie(res, result.refreshToken);
      setAccessCookie(res, result.accessToken);
      res.json(buildAuthResponse(result));
    } catch (error: any) {
      logger.error(error, 'Google Auth Controller Error');
      // The service logs the real cause; a refused or expired Google token is the common one.
      res.status(401).json({ error: 'Google sign-in failed. Please try again.' });
    }
  }

  static async me(req: Request, res: Response): Promise<void> {
    // Fetch the fresh user (including `plan`) so the client can gate Pro features.
    // req.user (the JWT payload) is only an id + claims; plan can change server-side.
    try {
      await expireGiftIfDue(req.user!.userId).catch((err) => logger.warn({ err }, 'gift expiry check failed'));
      const user = await prisma.user.findUnique({
        where: { id: req.user!.userId },
        select: {
          id: true, handle: true, displayName: true, avatarUrl: true, email: true,
          githubLogin: true, role: true, plan: true, coins: true, selectedBadge: true,
          subscription: { select: { status: true, provider: true, currentPeriodEnd: true } },
        },
      });
      if (!user) { res.status(404).json({ error: 'User not found' }); return; }
      // Sessions from before the signed-in hint existed lack it, so the website's pages thought they were
      // signed out. Any "who am I?" from the hub adds it.
      if (!req.cookies?.[SIGNED_IN_HINT]) res.cookie(SIGNED_IN_HINT, '1', { ...base('/', COOKIE_DOMAIN), httpOnly: false, maxAge: REFRESH_COOKIE_MAX_AGE });
      res.json({ user });
    } catch (error) {
      logger.error(error, 'Auth me error');
      res.status(500).json({ error: 'Something went wrong' });
    }
  }

  /**
   * Extension token handoff. The browser extension can't read the httpOnly
   * session cookie, so it calls this (with the cookie, via `credentials:'include'`)
   * to trade the signed-in session for a short-lived JWT it stores locally and
   * sends as `Authorization: Bearer` to git-service. This is what lets the
   * extension keep working after a single web sign-in. GET → not CSRF-guarded.
   *
   * The minted token carries a `jti` and is registered in Redis so the user can
   * list/revoke extension sessions from Settings (see extension-session.service).
   */
  static async extensionToken(req: Request, res: Response): Promise<void> {
    const userId = req.user!.userId;
    const jti = crypto.randomUUID();
    const token = signToken({ userId, tokenKind: 'extension', jti }, '7d');
    await trackExtensionSession(userId, jti, String(req.headers['user-agent'] ?? ''));
    res.json({ token });
  }

  /**
   * GET /api/auth/socket-token — a short-lived token for the website's own live-updates connection. Not listed
   * under "Signed-in apps and devices" (the site itself isn't a separate app) and it expires in 10 minutes.
   */
  static async socketToken(req: Request, res: Response): Promise<void> {
    res.json({ token: signToken({ userId: req.user!.userId, tokenKind: 'session' }, '10m') });
  }

  /**
   * POST /api/auth/app/code — the signed-in website hands a sign-in to the Overlay Mac app.
   * Mints an app token (listed and revocable with the extension sessions) and parks it in Redis
   * under a single-use code that the page passes to the app on 127.0.0.1; the token itself never
   * goes in a URL.
   */
  static async appCode(req: Request, res: Response): Promise<void> {
    try {
      const userId = req.user!.userId;
      const jti = crypto.randomUUID();
      const token = signToken({ userId, tokenKind: 'extension', jti }, '30d');
      await trackExtensionSession(userId, jti, 'Overlay for Mac');
      AuthService.recordAuth(userId, 'login', req, { method: 'google', app: 'mac' });
      const code = crypto.randomBytes(32).toString('hex');
      await redis.set(`${APP_EXCHANGE_PREFIX}${code}`, token, 'EX', MOBILE_EXCHANGE_TTL_SEC);
      void sendOnce('appConnected', userId);
      res.json({ code });
    } catch (error: any) {
      logger.error(error, 'App code error');
      res.status(500).json({ error: 'Something went wrong' });
    }
  }

  /** POST /api/auth/mail/download — the website tells us a signed-in person clicked Download (thank-you mail, once). */
  static async downloadMail(req: Request, res: Response): Promise<void> {
    void sendOnce('download', req.user!.userId);
    res.status(204).end();
  }

  /** POST /api/auth/app/exchange — the app trades the single-use code for its token. */
  static async appExchange(req: Request, res: Response): Promise<void> {
    try {
      const { code } = req.body;
      if (!code || typeof code !== 'string' || !/^[0-9a-f]{64}$/.test(code)) {
        res.status(400).json({ error: 'Exchange code is required' });
        return;
      }
      const key = `${APP_EXCHANGE_PREFIX}${code}`;
      const execResult = await redis.multi().get(key).del(key).exec();
      const token = execResult?.[0]?.[1] as string | null | undefined;
      if (!token) {
        res.status(400).json({ error: 'Invalid or expired code' });
        return;
      }
      res.json({ token });
    } catch (error: any) {
      logger.error(error, 'App exchange error');
      res.status(500).json({ error: 'Something went wrong' });
    }
  }

  /** GET /api/auth/extension/sessions — list live extension sessions (Settings UI). */
  static async listExtensionSessions(req: Request, res: Response): Promise<void> {
    try {
      const sessions = await listExtSessions(req.user!.userId);
      res.json({ sessions });
    } catch (error: any) {
      logger.error(error, 'List extension sessions error');
      res.status(500).json({ error: 'Something went wrong' });
    }
  }

  /** DELETE /api/auth/extension/sessions/:jti — revoke one extension token. */
  static async revokeExtensionSession(req: Request, res: Response): Promise<void> {
    try {
      const { jti } = req.params;
      if (!jti || typeof jti !== 'string' || !/^[0-9a-f-]{16,64}$/i.test(jti)) {
        res.status(400).json({ error: 'Valid jti is required' });
        return;
      }
      const revoked = await revokeExtSession(req.user!.userId, jti);
      if (!revoked) {
        res.status(404).json({ error: 'Session not found' });
        return;
      }
      AuthService.recordAuth(req.user!.userId, 'logout', req, { app: 'mac' });
      res.json({ ok: true });
    } catch (error: any) {
      logger.error(error, 'Revoke extension session error');
      res.status(500).json({ error: 'Something went wrong' });
    }
  }

  /** DELETE /api/auth/extension/sessions — revoke every extension token ("sign out everywhere"). */
  static async revokeAllExtensionSessions(req: Request, res: Response): Promise<void> {
    try {
      const count = await revokeAllExtSessions(req.user!.userId);
      if (count > 0) AuthService.recordAuth(req.user!.userId, 'logout', req, { app: 'mac', everywhere: true, count });
      res.json({ ok: true, revoked: count });
    } catch (error: any) {
      logger.error(error, 'Revoke all extension sessions error');
      res.status(500).json({ error: 'Something went wrong' });
    }
  }

  static async requestEmailLogin(req: Request, res: Response): Promise<void> {
    try {
      const { email } = req.body;
      if (!email || typeof email !== 'string') {
        res.status(400).json({ error: 'Email is required' });
        return;
      }

      await AuthService.sendMagicLink(email);
      res.json({ message: 'Magic link sent successfully!' });
    } catch (error: any) {
      logger.error(error, 'Auth Controller requestEmailLogin Error');
      res.status(500).json({ error: 'Email sign-in failed. Please try again.' });
    }
  }

  static async verifyEmailLogin(req: Request, res: Response): Promise<void> {
    try {
      const { token } = req.body;
      if (!token || typeof token !== 'string') {
        res.status(400).json({ error: 'Token is required' });
        return;
      }

      const result = await AuthService.verifyMagicLink(token, req);

      setRefreshCookie(res, result.refreshToken);
      setAccessCookie(res, result.accessToken);
      res.json(buildAuthResponse(result));
    } catch (error: any) {
      logger.error(error, 'Auth Controller verifyEmailLogin Error');
      res.status(400).json({ error: 'Verification failed. The link may have expired.' });
    }
  }

  /**
   * POST /api/auth/refresh
   * Reads the refresh token from the HttpOnly cookie, rotates the session,
   * and returns a new access token + sets a new refresh cookie.
   */
  static async refresh(req: Request, res: Response): Promise<void> {
    try {
      const oldRefreshToken = req.cookies?.[REFRESH_COOKIE];

      if (!oldRefreshToken || typeof oldRefreshToken !== 'string') {
        res.status(401).json({ error: 'Missing refresh token' });
        return;
      }

      const tokens = await AuthService.refreshSession(oldRefreshToken, req);

      setRefreshCookie(res, tokens.refreshToken);
      setAccessCookie(res, tokens.accessToken);
      res.json({ accessToken: tokens.accessToken });
    } catch (error: any) {
      // On any refresh failure, clear the cookie so the client doesn't retry
      clearRefreshCookie(res);
      logger.warn({ err: error.message }, 'Token refresh failed');
      res.status(401).json({ error: 'Session expired. Please sign in again.' });
    }
  }

  /**
   * POST /api/auth/logout
   * Revokes the session and clears the refresh cookie.
   */
  static async logout(req: Request, res: Response): Promise<void> {
    try {
      const refreshToken = req.cookies?.[REFRESH_COOKIE];

      if (refreshToken && typeof refreshToken === 'string') {
        const userId = await AuthService.revokeSession(refreshToken);
        if (userId) AuthService.recordAuth(userId, 'logout', req, { app: 'web' });
      }

      clearRefreshCookie(res);
      clearAccessCookie(res);
      res.json({ message: 'Logged out successfully' });
    } catch (error: any) {
      logger.error(error, 'Auth Controller logout Error');
      clearRefreshCookie(res);
      clearAccessCookie(res);
      res.json({ message: 'Logged out' });
    }
  }

  /**
   * POST /api/auth/dev
   * Instant sign-in for local development / testing without requiring OAuth keys.
   */
  static async devLogin(req: Request, res: Response): Promise<void> {
    try {
      if (env.NODE_ENV === 'production') {
        res.status(403).json({ error: 'Dev login is disabled in production' });
        return;
      }
      const result = await AuthService.devLogin(req);
      setRefreshCookie(res, result.refreshToken);
      setAccessCookie(res, result.accessToken);
      res.json(buildAuthResponse(result));
    } catch (error: any) {
      logger.error(error, 'Dev Auth Controller Error');
      res.status(500).json({ error: 'Internal server error during dev authentication' });
    }
  }
}

