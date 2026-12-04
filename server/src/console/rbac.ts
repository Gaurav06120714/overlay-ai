// Admin roles and permissions for admin.overlayai.dev. Every console API checks a permission server-side.
// Owners: the emails in ADMIN_EMAILS (always owner; can't be demoted or banned from the console) plus any
// AdminMember with role "owner". Everyone else needs an AdminMember row.
import crypto from 'crypto';
import { Request, Response, NextFunction } from 'express';
import { adminPrisma } from '../lib/prisma';
import logger from '../lib/logger';
import { redis } from '../lib/redis';
import { getSetting } from './settings';

export const PERMISSIONS = [
  'overview.read', 'users.read', 'users.write', 'users.ban', 'admins.manage',
  'analytics.read', 'usage.read', 'ai.read', 'versions.read', 'versions.write',
  'support.read', 'support.write', 'feedback.read', 'feedback.write',
  'announce.read', 'announce.send', 'flags.read', 'flags.write',
  'growth.read', 'growth.write', 'export.run', 'security.read', 'audit.read',
  'infra.read', 'syncs.read', 'syncs.retry', 'maintenance.write',
] as const;
export type Permission = (typeof PERMISSIONS)[number];
export type Role = 'owner' | 'super_admin' | 'support' | 'analyst' | 'moderator';
export const ROLES: Role[] = ['owner', 'super_admin', 'support', 'analyst', 'moderator'];

export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  owner: PERMISSIONS,
  super_admin: PERMISSIONS,
  support: ['overview.read', 'users.read', 'support.read', 'support.write', 'feedback.read', 'feedback.write',
    'announce.read', 'syncs.read', 'syncs.retry', 'versions.read'],
  analyst: ['overview.read', 'analytics.read', 'usage.read', 'ai.read', 'versions.read', 'feedback.read',
    'growth.read', 'syncs.read', 'infra.read', 'export.run', 'announce.read', 'flags.read', 'support.read'],
  moderator: ['overview.read', 'users.read', 'users.ban', 'feedback.read', 'feedback.write', 'support.read', 'audit.read'],
};

/** Rank for "who may change whom": you can only manage roles strictly below your own (owners manage all). */
export const ROLE_RANK: Record<Role, number> = { owner: 4, super_admin: 3, support: 1, analyst: 1, moderator: 1 };

export const ownerEmails = (): string[] =>
  (process.env.ADMIN_EMAILS || '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);

export interface AdminContext {
  userId: string; email: string | null; role: Role; permissions: Permission[];
  envOwner: boolean; totpEnabled: boolean; twoFactorVerified: boolean; twoFactorRequired: boolean;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express { interface Request { admin?: AdminContext } }
}

const memVerified = new Map<string, number>(); // fallback when Redis is down
const TWO_FA_TTL_SEC = 12 * 3600;

/**
 * Identifies this browser sign-in (not the person) so a 2FA check covers one sign-in only. Uses the session
 * family, which survives refresh-token rotation, so admins aren't asked again every time the token renews.
 */
export async function sessionKey(req: Request): Promise<string> {
  const refresh = req.cookies?.cv_refresh;
  if (refresh) {
    try {
      const hash = crypto.createHash('sha256').update(String(refresh)).digest('hex');
      const s = await adminPrisma.authSession.findUnique({ where: { refreshTokenHash: hash }, select: { familyId: true } });
      if (s?.familyId) return `f:${s.familyId}`;
    } catch { /* fall through */ }
  }
  const raw = refresh || req.headers.authorization || req.cookies?.cv_access || req.ip || '';
  return crypto.createHash('sha256').update(String(raw)).digest('hex').slice(0, 32);
}

export async function markTwoFactorVerified(req: Request, userId: string): Promise<void> {
  const k = `adm2fa:${userId}:${await sessionKey(req)}`;
  memVerified.set(k, Date.now() + TWO_FA_TTL_SEC * 1000);
  try { await redis.set(k, '1', 'EX', TWO_FA_TTL_SEC); } catch { /* memory fallback */ }
}

async function isTwoFactorVerified(req: Request, userId: string): Promise<boolean> {
  const k = `adm2fa:${userId}:${await sessionKey(req)}`;
  if ((memVerified.get(k) ?? 0) > Date.now()) return true;
  try { return (await redis.exists(k)) === 1; } catch { return false; }
}

/** Works out someone's console role, or null if they have none. */
export async function resolveAdmin(req: Request, userId: string): Promise<AdminContext | null> {
  const [u, member] = await Promise.all([
    adminPrisma.user.findUnique({ where: { id: userId }, select: { email: true, deletedAt: true } }),
    adminPrisma.adminMember.findUnique({ where: { userId } }).catch(() => null),
  ]);
  if (!u || u.deletedAt) return null;
  const envOwner = !!u.email && ownerEmails().includes(u.email.toLowerCase());
  const role: Role | null = envOwner ? 'owner' : (member?.role as Role | undefined) ?? null;
  if (!role) return null;
  const security = await getSetting<{ require2fa?: boolean }>('security', {});
  const totpEnabled = !!member?.totpEnabled;
  return {
    userId, email: u.email, role, permissions: [...ROLE_PERMISSIONS[role]], envOwner, totpEnabled,
    twoFactorRequired: totpEnabled || !!security.require2fa,
    twoFactorVerified: totpEnabled ? await isTwoFactorVerified(req, userId) : false,
  };
}

/** Paths a signed-in admin can reach before finishing 2FA (to see who they are and to enrol / verify). */
const PRE_2FA = ['/me', '/2fa/'];

export async function requireAdmin(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const ctx = await resolveAdmin(req, req.user!.userId);
    if (!ctx) { res.status(403).json({ error: 'This account has no access to the admin console.' }); return; }
    req.admin = ctx;
    const open = PRE_2FA.some((p) => req.path === p || req.path.startsWith(p));
    if (!open && ctx.twoFactorRequired) {
      if (!ctx.totpEnabled) { res.status(401).json({ error: 'Set up two-factor authentication to use the console.', need2faSetup: true }); return; }
      if (!ctx.twoFactorVerified) { res.status(401).json({ error: 'Enter your 2FA code.', need2fa: true }); return; }
    }
    next();
  } catch (e) {
    logger.error(e, 'admin check failed');
    res.status(500).json({ error: 'Something went wrong' });
  }
}

export const can = (req: Request, p: Permission): boolean => !!req.admin?.permissions.includes(p);

export function requirePerm(...perms: Permission[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (perms.every((p) => can(req, p))) { next(); return; }
    res.status(403).json({ error: `Your role (${req.admin?.role ?? 'none'}) can't do this.`, missing: perms.filter((p) => !can(req, p)) });
  };
}

/**
 * Audit an admin action with before/after values. Best effort: never blocks the action.
 * Sensitive values (secrets, tokens) must not be passed in.
 */
export function auditAdmin(req: Request, what: string, target: { type: string; id?: string | null }, before?: unknown, after?: unknown, extra: Record<string, unknown> = {}): void {
  try {
    Promise.resolve(adminPrisma.auditLog.create({
      data: {
        userId: req.user?.userId ?? null, action: 'admin', targetType: target.type, targetId: target.id ?? null, ip: req.ip || null,
        metadata: JSON.parse(JSON.stringify({ what, role: req.admin?.role, before: before ?? null, after: after ?? null, ...extra })),
      },
    })).catch((err) => logger.warn({ err }, 'audit write failed'));
  } catch (err) { logger.warn({ err }, 'audit write failed'); }
}
