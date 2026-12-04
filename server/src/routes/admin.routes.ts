// Owner console for admin.overlayai.dev: every account, its sign-ins and sign-outs, platforms and activity.
// Only accounts whose email is listed in the ADMIN_EMAILS setting (comma-separated, set in the hosting
// dashboard, never in git) may use it; everyone else gets 403. With no setting, nobody gets in. Owner actions
// (gift coins, admin role, ban/unban) are written to the audit trail.
import { Router, Request, Response, NextFunction } from 'express';
import { requireAuth } from '../middlewares/auth.middleware';
import { adminPrisma } from '../lib/prisma';
import logger from '../lib/logger';
import { setBanned } from '../lib/bans';
import { revokeAllExtensionSessions } from '../services/extension-session.service';
import { GIFT_PROVIDER } from '../services/plan.service';
import { requireAdmin, requirePerm, can, auditAdmin } from '../console/rbac';
import manageRoutes from '../console/manage.routes';
import insightsRoutes from '../console/insights.routes';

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

// Every console API: signed in, has a console role, and (when required) has passed 2FA. Each route then checks
// its own permission. requireOwner stays exported for anything that still wants "owners only".
router.use(requireAuth, requireAdmin);
router.use(manageRoutes);   // /me, /2fa/*, /admins, /security, /audit, /flags, /maintenance, /support, /feedback, /announcements, /growth, /coupons
router.use(insightsRoutes); // /analytics, /usage, /ai, /versions, /infra, /incidents, /syncs/insights, /export

const PAGE = 25;
const skipOf = (req: Request) => Math.max(0, parseInt(String(req.query.skip ?? '0'), 10) || 0);
const who = { id: true, handle: true, displayName: true, email: true, avatarUrl: true } as const;

/** Records an owner action in the audit trail (best effort). */
function audit(req: Request, targetId: string, metadata: Record<string, unknown>): void {
  adminPrisma.auditLog.create({
    data: { userId: req.user!.userId, action: 'admin', targetType: 'user', targetId, ip: req.ip || null, metadata: metadata as object },
  }).catch(() => undefined);
}

router.get('/overview', requirePerm('overview.read'), async (_req: Request, res: Response) => {
  const [admins, activeSubscriptions, payments, problemsSynced, syncRuns, failedSyncs, everLoggedIn, money, liveUsers, recentSignups, recentSubscribers, recentSyncs] = await Promise.all([
    adminPrisma.user.count({ where: { role: 'admin' } }),
    adminPrisma.subscription.count({ where: { status: 'active' } }),
    adminPrisma.payment.count(),
    adminPrisma.problem.count(),
    adminPrisma.syncRun.count(),
    adminPrisma.syncRun.count({ where: { status: 'failed' } }),
    adminPrisma.user.count({ where: { lastSeenAt: { not: null } } }),
    adminPrisma.payment.aggregate({ _sum: { amount: true, refundedAmt: true }, where: { status: { in: ['succeeded', 'partially_refunded'] } } }),
    adminPrisma.user.findMany({ where: { lastSeenAt: { gte: ago(2 * 60_000) } }, orderBy: { lastSeenAt: 'desc' }, take: 50, select: { ...who, lastSeenAt: true } }),
    adminPrisma.user.findMany({ orderBy: { createdAt: 'desc' }, take: 5, select: { ...who, createdAt: true } }),
    adminPrisma.subscription.findMany({ where: { status: 'active' }, orderBy: { createdAt: 'desc' }, take: 5, select: { id: true, plan: true, provider: true, currentPeriodEnd: true, createdAt: true, user: { select: who } } }),
    adminPrisma.syncRun.findMany({ orderBy: { createdAt: 'desc' }, take: 5, select: { id: true, status: true, trigger: true, itemsFetched: true, itemsPushed: true, errorCode: true, createdAt: true, user: { select: who }, connection: { select: { platform: true } } } }),
  ]);
  const extra = {
    admins, activeSubscriptions, payments, problemsSynced, syncRuns, failedSyncs, everLoggedIn,
    revenueMinor: (money._sum.amount ?? 0) - (money._sum.refundedAmt ?? 0),
    liveUsers, recentSignups, recentSubscribers, recentSyncs,
  };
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
    ...extra,
    users, newDay, newWeek, activeNow, activeDay, signInsDay, signOutsDay,
    providers: { google, github },
    platforms: Object.fromEntries(platforms.map((p) => [p.platform, p._count._all])),
    signupsPerDay: Object.entries(perDay).map(([day, count]) => ({ day, count })),
  });
});

router.get('/users', requirePerm('users.read'), async (req: Request, res: Response) => {
  const q = String(req.query.q ?? '').trim();
  const filter = String(req.query.filter ?? '');
  const skip = skipOf(req);
  const search = q
    ? { OR: [{ email: { contains: q, mode: 'insensitive' as const } }, { handle: { contains: q, mode: 'insensitive' as const } }, { displayName: { contains: q, mode: 'insensitive' as const } }, { githubLogin: { contains: q, mode: 'insensitive' as const } }] }
    : {};
  const segment = filter === 'admins' ? { role: 'admin' as const } : filter === 'pro' ? { plan: { in: ['pro' as const, 'max' as const] } }
    : filter === 'banned' ? { deletedAt: { not: null } } : filter === 'active' ? { deletedAt: null } : {};
  const where = { ...segment, ...search };
  const [rows, total] = await Promise.all([adminPrisma.user.findMany({
    where, orderBy: { createdAt: 'desc' }, take: PAGE, skip,
    select: {
      id: true, handle: true, displayName: true, email: true, avatarUrl: true, plan: true, coins: true, role: true, deletedAt: true,
      createdAt: true, lastSeenAt: true,
      oauthIdentities: { select: { provider: true } },
      connections: { where: { deletedAt: null }, select: { platform: true, username: true } },
      _count: { select: { authSessions: true } },
    },
  }), adminPrisma.user.count({ where })]);
  res.json({
    total, skip, take: PAGE,
    users: rows.map(({ oauthIdentities, _count, ...u }) => ({
      ...u, providers: [...new Set(oauthIdentities.map((o) => o.provider))], sessions: _count.authSessions,
    })),
  });
});

router.get('/users/:id', requirePerm('users.read'), async (req: Request, res: Response) => {
  const u = await adminPrisma.user.findUnique({
    where: { id: String(req.params.id) },
    select: {
      id: true, handle: true, displayName: true, email: true, avatarUrl: true, plan: true, role: true, coins: true,
      rating: true, createdAt: true, updatedAt: true, deletedAt: true, lastSeenAt: true, githubLogin: true, publicProfileEnabled: true, betaTester: true, country: true,
      oauthIdentities: { select: { provider: true, createdAt: true } },
      connections: { where: { deletedAt: null }, select: { platform: true, username: true, solvedCount: true, verified: true, syncEnabled: true, tokenStatus: true, createdAt: true, lastSyncedAt: true } },
      authSessions: { orderBy: { createdAt: 'desc' }, take: 50, select: { id: true, createdAt: true, revokedAt: true, expiresAt: true, userAgent: true, ip: true } },
      subscription: { select: { plan: true, status: true, provider: true, currentPeriodEnd: true, canceledAt: true, createdAt: true } },
      payments: { take: 10, orderBy: { createdAt: 'desc' }, select: { id: true, amount: true, currency: true, status: true, plan: true, provider: true, refundedAmt: true, createdAt: true } },
      syncRuns: { take: 10, orderBy: { createdAt: 'desc' }, select: { id: true, status: true, trigger: true, itemsFetched: true, itemsPushed: true, errorCode: true, startedAt: true, finishedAt: true, createdAt: true, connection: { select: { platform: true } } } },
      statsSnapshots: { select: { platform: true, payload: true, fetchedAt: true } },
      _count: { select: { followers: true, following: true, notifications: true, problems: true, syncRuns: true } },
    },
  });
  if (!u) { res.status(404).json({ error: 'No such user' }); return; }
  const byPlatform = await adminPrisma.problem.groupBy({ by: ['platform'], where: { userId: u.id }, _count: { _all: true } });
  res.json({
    user: { ...u, authSessions: u.authSessions.map((s) => ({ ...s, device: device(s.userAgent) })) },
    problemsByPlatform: Object.fromEntries(byPlatform.map((p) => [p.platform, p._count._all])),
    owner: adminEmails().includes((u.email || '').toLowerCase()),
  });
});

/** Owner actions on one account: gift coins, admin role on/off, ban/unban. Every change is audited. */
router.patch('/users/:id', async (req: Request, res: Response) => {
  const id = String(req.params.id);
  const body = (req.body ?? {}) as { action?: string; amount?: unknown; role?: string };
  const target = await adminPrisma.user.findUnique({ where: { id }, select: { id: true, email: true, plan: true, coins: true, role: true, deletedAt: true } });
  if (!target) { res.status(404).json({ error: 'No such user' }); return; }
  const need = body.action === 'ban' || body.action === 'unban' ? 'users.ban' : body.role ? 'admins.manage' : 'users.write';
  if (!can(req, need)) { res.status(403).json({ error: `Your role (${req.admin?.role}) can’t do this.`, missing: [need] }); return; }
  auditAdmin(req, `user.${body.action || 'role'}`, { type: 'user', id },
    { plan: target.plan, coins: target.coins, role: target.role, banned: !!target.deletedAt },
    { action: body.action ?? null, plan: (body as { plan?: unknown }).plan ?? null, months: (body as { months?: unknown }).months ?? null, amount: body.amount ?? null, role: body.role ?? null });

  if (body.action === 'gift') {
    const amount = Math.floor(Number(body.amount));
    if (!Number.isFinite(amount) || amount <= 0 || amount > 10_000_000) {
      res.status(400).json({ error: 'Enter a valid amount (1–10,000,000).' }); return;
    }
    const [updated] = await adminPrisma.$transaction([
      adminPrisma.user.update({ where: { id }, data: { coins: { increment: amount } }, select: { coins: true } }),
      adminPrisma.notification.create({ data: { userId: id, type: 'system', title: `🎁 ${amount.toLocaleString()} coins from the Overlay team`, body: 'Spend them in the Badge Shop.' } }),
    ]);
    res.json({ ok: true, coins: updated.coins }); return;
  }

  if (body.action === 'plan') {
    const plan = String((body as { plan?: unknown }).plan);
    const months = Math.floor(Number((body as { months?: unknown }).months ?? 0)); // 0 = forever
    if (!['free', 'pro', 'max'].includes(plan)) { res.status(400).json({ error: 'Pick Free, Pro or Max.' }); return; }
    if (!Number.isFinite(months) || months < 0 || months > 60) { res.status(400).json({ error: 'Pick a length of 0–60 months.' }); return; }
    const now = new Date();
    if (plan === 'free') {
      // Take a gifted plan back. A paid subscription (if there ever is one) is left to its provider.
      await adminPrisma.$transaction([
        adminPrisma.user.update({ where: { id }, data: { plan: 'free' } }),
        adminPrisma.subscription.updateMany({ where: { userId: id, provider: GIFT_PROVIDER, status: 'active' }, data: { status: 'canceled', canceledAt: now } }),
      ]);
      res.json({ ok: true, plan: 'free' }); return;
    }
    const end = months > 0 ? new Date(now.getFullYear(), now.getMonth() + months, now.getDate(), now.getHours(), now.getMinutes()) : null;
    const label = plan === 'max' ? 'Max' : 'Pro';
    const length = months === 0 ? 'forever' : months === 1 ? 'for 1 month' : months === 12 ? 'for 1 year' : `for ${months} months`;
    const sub = { provider: GIFT_PROVIDER, providerRef: `admin:${req.user!.userId}`, plan, status: 'active' as const, currentPeriodEnd: end, canceledAt: null, metadata: { giftedBy: req.user!.userId, months } };
    await adminPrisma.$transaction([
      adminPrisma.user.update({ where: { id }, data: { plan: plan as 'pro' | 'max' } }),
      adminPrisma.subscription.upsert({ where: { userId: id }, create: { userId: id, ...sub }, update: sub }),
      adminPrisma.notification.create({ data: { userId: id, type: 'system', title: `🎁 Overlay ${label} ${length}, from the Overlay team`, body: end ? `Enjoy every ${label} feature until ${end.toDateString()}.` : `Enjoy every ${label} feature. It doesn't expire.` } }),
    ]);
    res.json({ ok: true, plan, until: end }); return;
  }

  if (body.action === 'ban' || body.action === 'unban') {
    // Owners can't be banned from here, so nobody locks themselves out of the console.
    if (body.action === 'ban' && adminEmails().includes((target.email || '').toLowerCase())) {
      res.status(400).json({ error: 'Owner accounts can’t be banned.' }); return;
    }
    const banned = body.action === 'ban';
    await adminPrisma.user.update({ where: { id }, data: { deletedAt: banned ? new Date() : null } });
    await setBanned(id, banned);
    if (banned) {
      // Sign them out everywhere: web sessions and the Mac app / extension.
      await adminPrisma.authSession.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
      await revokeAllExtensionSessions(id).catch(() => 0);
    }
    res.json({ ok: true, banned }); return;
  }

  if (body.role === 'admin' || body.role === 'user') {
    const updated = await adminPrisma.user.update({ where: { id }, data: { role: body.role }, select: { role: true } });
    res.json({ ok: true, role: updated.role }); return;
  }

  res.status(400).json({ error: 'No valid action' });
});

/** Every sync run across all accounts, newest first; ?status=failed etc. */
router.get('/syncs', requirePerm('syncs.read'), async (req: Request, res: Response) => {
  const status = String(req.query.status ?? '');
  const valid = ['queued', 'running', 'success', 'partial', 'failed', 'expired', 'skipped'];
  const where = valid.includes(status) ? { status: status as 'failed' } : {};
  const skip = skipOf(req);
  const [items, total] = await Promise.all([
    adminPrisma.syncRun.findMany({ where, take: PAGE, skip, orderBy: { createdAt: 'desc' }, select: { id: true, status: true, trigger: true, itemsFetched: true, itemsPushed: true, errorCode: true, startedAt: true, finishedAt: true, createdAt: true, user: { select: who }, connection: { select: { platform: true, username: true } } } }),
    adminPrisma.syncRun.count({ where }),
  ]);
  res.json({ items, total, skip, take: PAGE });
});

/** ?type=errors (failed syncs) or ?type=audit (the audit trail). */
router.get('/logs', requirePerm('audit.read'), async (req: Request, res: Response) => {
  const skip = skipOf(req);
  if (req.query.type === 'audit') {
    const [items, total] = await Promise.all([
      adminPrisma.auditLog.findMany({ take: PAGE, skip, orderBy: { createdAt: 'desc' }, select: { id: true, action: true, targetType: true, targetId: true, ip: true, metadata: true, createdAt: true, user: { select: who } } }),
      adminPrisma.auditLog.count(),
    ]);
    res.json({ items, total, skip, take: PAGE }); return;
  }
  const where = { status: 'failed' as const };
  const [items, total] = await Promise.all([
    adminPrisma.syncRun.findMany({ where, take: PAGE, skip, orderBy: { createdAt: 'desc' }, select: { id: true, status: true, trigger: true, errorCode: true, startedAt: true, finishedAt: true, createdAt: true, user: { select: who }, connection: { select: { platform: true, username: true } } } }),
    adminPrisma.syncRun.count({ where }),
  ]);
  res.json({ items, total, skip, take: PAGE });
});

/** Can we reach each coding platform right now, and how fast? */
router.get('/health', requirePerm('infra.read'), async (_req: Request, res: Response) => {
  const ping = async (name: string, url: string, init?: RequestInit) => {
    const start = Date.now();
    try {
      const r = await fetch(url, { ...init, signal: AbortSignal.timeout(8000) });
      return { name, status: r.status < 500 ? 'up' : 'down', responseMs: Date.now() - start, endpoint: url };
    } catch {
      return { name, status: 'down', responseMs: Date.now() - start, endpoint: url };
    }
  };
  const results = await Promise.all([
    ping('LeetCode', 'https://leetcode.com/graphql', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query: '{ __typename }' }) }),
    ping('Codeforces', 'https://codeforces.com/api/user.info?handles=tourist'),
    ping('CodeChef', 'https://www.codechef.com/api/list/contests/all?sort_by=START&sorting_order=asc&offset=0&mode=all'),
    ping('HackerRank', 'https://www.hackerrank.com/rest/contests/master/tracks'),
  ]);
  res.json({ results, checkedAt: new Date().toISOString() });
});

/** Sign-ins and sign-outs across all accounts in the last 30 days, newest first. */
router.get('/activity', requirePerm('users.read'), async (_req: Request, res: Response) => {
  const since = ago(30 * 24 * HOUR);
  const sessions = await adminPrisma.authSession.findMany({
    where: { OR: [{ createdAt: { gte: since } }, { revokedAt: { gte: since } }] },
    orderBy: { createdAt: 'desc' }, take: 300,
    select: { createdAt: true, revokedAt: true, userAgent: true, ip: true, user: { select: { id: true, handle: true, displayName: true, email: true } } },
  });
  // The Mac app signs in with its own token (no web session row), so its sign-ins/outs come from the audit trail.
  const appAudit = await adminPrisma.auditLog.findMany({
    where: { createdAt: { gte: since }, action: { in: ['login', 'logout'] }, metadata: { path: ['app'], equals: 'mac' } },
    orderBy: { createdAt: 'desc' }, take: 300,
    select: { action: true, createdAt: true, ip: true, user: { select: { id: true, handle: true, displayName: true, email: true } } },
  }).catch(() => []);
  const events = [
    ...sessions.flatMap((s) => [
      { kind: 'sign-in', at: s.createdAt, device: device(s.userAgent), ip: s.ip, user: s.user },
      ...(s.revokedAt ? [{ kind: 'sign-out', at: s.revokedAt, device: device(s.userAgent), ip: s.ip, user: s.user }] : []),
    ]),
    ...appAudit.filter((a) => a.user).map((a) => ({
      kind: a.action === 'login' ? 'sign-in' : 'sign-out', at: a.createdAt, device: 'Overlay for Mac', ip: a.ip, user: a.user!,
    })),
  ].sort((a, b) => +b.at - +a.at).slice(0, 300);
  res.json({ events });
});

export default router;
