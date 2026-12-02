// Owner console for admin.overlayai.dev: every account, its sign-ins and sign-outs, platforms and activity.
// Only accounts whose email is listed in the ADMIN_EMAILS setting (comma-separated, set in the hosting
// dashboard, never in git) may use it; everyone else gets 403. With no setting, nobody gets in. Read-only.
import { Router, Request, Response, NextFunction } from 'express';
import { requireAuth } from '../middlewares/auth.middleware';
import { adminPrisma } from '../lib/prisma';
import logger from '../lib/logger';

const router = Router();

export const adminEmails = (): string[] =>
  (process.env.ADMIN_EMAILS || '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);

/** Lets the request through only for an owner account. */
export async function requireOwner(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const u = await adminPrisma.user.findUnique({ where: { id: req.user!.userId }, select: { email: true } });
    if (!u?.email || !adminEmails().includes(u.email.toLowerCase())) {
      res.status(403).json({ error: 'This account has no access to the admin console.' });
      return;
    }
    next();
  } catch (e) {
    logger.error(e, 'admin check failed');
    res.status(500).json({ error: 'Something went wrong' });
  }
}

const HOUR = 3600_000;
const ago = (ms: number) => new Date(Date.now() - ms);

/** "Chrome on macOS" from a user-agent string (enough to tell devices apart). */
export function device(ua: string | null | undefined): string {
  if (!ua) return 'Unknown';
  if (/Overlay for Mac/i.test(ua)) return 'Overlay for Mac';
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Brave/.test(ua) ? 'Brave'
    : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : /curl/i.test(ua) ? 'curl' : 'Browser';
  const os = /iPhone|iPad/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Mac OS X|Macintosh/.test(ua) ? 'macOS'
    : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : '';
  return os ? `${browser} on ${os}` : browser;
}

router.use(requireAuth, requireOwner);

router.get('/me', (_req, res) => res.json({ ok: true }));

router.get('/overview', async (_req: Request, res: Response) => {
  const [users, newDay, newWeek, activeNow, activeDay, signInsDay, signOutsDay, platforms, google, github] = await Promise.all([
    adminPrisma.user.count(),
    adminPrisma.user.count({ where: { createdAt: { gte: ago(24 * HOUR) } } }),
    adminPrisma.user.count({ where: { createdAt: { gte: ago(7 * 24 * HOUR) } } }),
    adminPrisma.user.count({ where: { lastSeenAt: { gte: ago(5 * 60_000) } } }),
    adminPrisma.user.count({ where: { lastSeenAt: { gte: ago(24 * HOUR) } } }),
    adminPrisma.authSession.count({ where: { createdAt: { gte: ago(24 * HOUR) } } }),
    adminPrisma.authSession.count({ where: { revokedAt: { gte: ago(24 * HOUR) } } }),
    adminPrisma.connection.groupBy({ by: ['platform'], where: { deletedAt: null }, _count: { _all: true } }),
    adminPrisma.oAuthIdentity.count({ where: { provider: 'google' } }),
    adminPrisma.oAuthIdentity.count({ where: { provider: 'github' } }),
  ]);
  // Sign-ups per day for the last 14 days.
  const recent = await adminPrisma.user.findMany({ where: { createdAt: { gte: ago(14 * 24 * HOUR) } }, select: { createdAt: true } });
  const perDay: Record<string, number> = {};
  for (let i = 13; i >= 0; i--) perDay[new Date(Date.now() - i * 24 * HOUR).toISOString().slice(0, 10)] = 0;
  for (const u of recent) { const d = u.createdAt.toISOString().slice(0, 10); if (d in perDay) perDay[d]++; }
  res.json({
    users, newDay, newWeek, activeNow, activeDay, signInsDay, signOutsDay,
    providers: { google, github },
    platforms: Object.fromEntries(platforms.map((p) => [p.platform, p._count._all])),
    signupsPerDay: Object.entries(perDay).map(([day, count]) => ({ day, count })),
  });
});

router.get('/users', async (req: Request, res: Response) => {
  const q = String(req.query.q ?? '').trim();
  const where = q
    ? { OR: [{ email: { contains: q, mode: 'insensitive' as const } }, { handle: { contains: q, mode: 'insensitive' as const } }, { displayName: { contains: q, mode: 'insensitive' as const } }] }
    : {};
  const rows = await adminPrisma.user.findMany({
    where, orderBy: { createdAt: 'desc' }, take: 200,
    select: {
      id: true, handle: true, displayName: true, email: true, avatarUrl: true, plan: true, coins: true,
      createdAt: true, lastSeenAt: true,
      oauthIdentities: { select: { provider: true } },
      connections: { where: { deletedAt: null }, select: { platform: true, username: true } },
      _count: { select: { authSessions: true } },
    },
  });
  res.json({
    users: rows.map(({ oauthIdentities, _count, ...u }) => ({
      ...u, providers: [...new Set(oauthIdentities.map((o) => o.provider))], sessions: _count.authSessions,
    })),
  });
});

router.get('/users/:id', async (req: Request, res: Response) => {
  const u = await adminPrisma.user.findUnique({
    where: { id: String(req.params.id) },
    select: {
      id: true, handle: true, displayName: true, email: true, avatarUrl: true, plan: true, role: true, coins: true,
      rating: true, createdAt: true, lastSeenAt: true, githubLogin: true,
      oauthIdentities: { select: { provider: true, createdAt: true } },
      connections: { where: { deletedAt: null }, select: { platform: true, username: true, solvedCount: true, verified: true, createdAt: true, lastSyncedAt: true } },
      authSessions: { orderBy: { createdAt: 'desc' }, take: 50, select: { id: true, createdAt: true, revokedAt: true, expiresAt: true, userAgent: true, ip: true } },
      _count: { select: { followers: true, following: true, notifications: true } },
    },
  });
  if (!u) { res.status(404).json({ error: 'No such user' }); return; }
  res.json({ user: { ...u, authSessions: u.authSessions.map((s) => ({ ...s, device: device(s.userAgent) })) } });
});

/** Sign-ins and sign-outs across all accounts in the last 30 days, newest first. */
router.get('/activity', async (_req: Request, res: Response) => {
  const since = ago(30 * 24 * HOUR);
  const sessions = await adminPrisma.authSession.findMany({
    where: { OR: [{ createdAt: { gte: since } }, { revokedAt: { gte: since } }] },
    orderBy: { createdAt: 'desc' }, take: 300,
    select: { createdAt: true, revokedAt: true, userAgent: true, ip: true, user: { select: { id: true, handle: true, displayName: true, email: true } } },
  });
  const events = sessions.flatMap((s) => [
    { kind: 'sign-in', at: s.createdAt, device: device(s.userAgent), ip: s.ip, user: s.user },
    ...(s.revokedAt ? [{ kind: 'sign-out', at: s.revokedAt, device: device(s.userAgent), ip: s.ip, user: s.user }] : []),
  ]).sort((a, b) => +b.at - +a.at).slice(0, 300);
  res.json({ events });
});

export default router;
