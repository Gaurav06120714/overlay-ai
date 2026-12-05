// Admin console: people & operations (team/RBAC, 2FA, security, flags, maintenance, support, feedback,
// announcements, referrals & coupons, audit). Mounted inside routes/admin.routes.ts after requireAuth + requireAdmin.
import { Router, Request, Response } from 'express';
import { adminPrisma } from '../lib/prisma';
import { encryptToken, decryptToken } from '../lib/crypto';
import {
  requirePerm, auditAdmin, ROLES, ROLE_RANK, ROLE_PERMISSIONS, PERMISSIONS, Role, markTwoFactorVerified, ownerEmails,
} from './rbac';
import { newTotpSecret, verifyTotp, otpauthUri } from './totp';
import { getSetting, setSetting, Maintenance } from './settings';
import { clearFlagCache, bucket } from './flags';
import { securityEvent } from './security';
import { deliverAnnouncement } from './announce';
import { GIFT_PROVIDER } from '../services/plan.service';
import { sendTicketMail } from '../services/ticketMail.service';

const router = Router();
const PAGE = 25;
const skipOf = (req: Request) => Math.max(0, Math.floor(Number(req.query.skip) || 0));
const str = (v: unknown, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const who = { id: true, handle: true, displayName: true, email: true, avatarUrl: true } as const;

const sealSecret = (s: string) => { const { cipher, iv } = encryptToken(s); return `${cipher.toString('base64')}.${iv.toString('base64')}`; };
const openSecret = (v: string) => { const [c, i] = v.split('.'); return decryptToken(Buffer.from(c, 'base64'), Buffer.from(i, 'base64')); };

async function usersById(ids: (string | null | undefined)[]) {
  const list = [...new Set(ids.filter(Boolean) as string[])];
  if (!list.length) return new Map<string, { id: string; handle: string; displayName: string | null; email: string | null; avatarUrl: string | null }>();
  const rows = await adminPrisma.user.findMany({ where: { id: { in: list } }, select: who });
  return new Map(rows.map((r) => [r.id, r]));
}

// ── Who am I ───────────────────────────────────────────────────────────────────
router.get('/me', async (req, res) => {
  const a = req.admin!;
  const security = await getSetting<{ require2fa?: boolean }>('security');
  res.json({
    ok: true, userId: a.userId, email: a.email, role: a.role, permissions: a.permissions, envOwner: a.envOwner,
    twoFactor: { enabled: a.totpEnabled, verified: a.twoFactorVerified, required: a.twoFactorRequired, orgRequired: !!security.require2fa },
  });
});

// ── 2FA (TOTP) ─────────────────────────────────────────────────────────────────
router.post('/2fa/setup', async (req, res) => {
  const a = req.admin!;
  const m = await adminPrisma.adminMember.findUnique({ where: { userId: a.userId } });
  if (m?.totpEnabled) { res.status(400).json({ error: '2FA is already on. Turn it off first to set up a new device.' }); return; }
  const secret = newTotpSecret();
  await adminPrisma.adminMember.upsert({
    where: { userId: a.userId }, create: { userId: a.userId, role: a.role, totpSecret: sealSecret(secret) }, update: { totpSecret: sealSecret(secret) },
  });
  res.json({ secret, uri: otpauthUri(secret, a.email || a.userId) });
});

router.post('/2fa/enable', async (req, res) => {
  const a = req.admin!;
  const m = await adminPrisma.adminMember.findUnique({ where: { userId: a.userId } });
  if (!m?.totpSecret) { res.status(400).json({ error: 'Start the setup first.' }); return; }
  if (!verifyTotp(openSecret(m.totpSecret), str(req.body?.code, 10))) { res.status(400).json({ error: 'That code didn’t match. Check the time on your phone and try again.' }); return; }
  await adminPrisma.adminMember.update({ where: { userId: a.userId }, data: { totpEnabled: true } });
  await markTwoFactorVerified(req, a.userId);
  securityEvent('2fa_enabled', a.userId, req);
  res.json({ ok: true });
});

router.post('/2fa/verify', async (req, res) => {
  const a = req.admin!;
  const m = await adminPrisma.adminMember.findUnique({ where: { userId: a.userId } });
  if (!m?.totpEnabled || !m.totpSecret) { res.status(400).json({ error: '2FA isn’t set up.' }); return; }
  if (!verifyTotp(openSecret(m.totpSecret), str(req.body?.code, 10))) {
    securityEvent('2fa_failed', a.userId, req, {}, 'warning');
    res.status(400).json({ error: 'Wrong code.' }); return;
  }
  await markTwoFactorVerified(req, a.userId);
  res.json({ ok: true });
});

router.post('/2fa/disable', async (req, res) => {
  const a = req.admin!;
  const m = await adminPrisma.adminMember.findUnique({ where: { userId: a.userId } });
  if (!m?.totpEnabled || !m.totpSecret) { res.json({ ok: true }); return; }
  if (!verifyTotp(openSecret(m.totpSecret), str(req.body?.code, 10))) { res.status(400).json({ error: 'Wrong code.' }); return; }
  await adminPrisma.adminMember.update({ where: { userId: a.userId }, data: { totpEnabled: false, totpSecret: null } });
  securityEvent('2fa_disabled', a.userId, req, {}, 'warning');
  res.json({ ok: true });
});

// ── Team & roles ───────────────────────────────────────────────────────────────
router.get('/admins', requirePerm('admins.manage'), async (_req, res) => {
  const members = await adminPrisma.adminMember.findMany({ orderBy: { createdAt: 'asc' } });
  const envOwners = await adminPrisma.user.findMany({ where: { email: { in: ownerEmails(), mode: 'insensitive' } }, select: { ...who, lastSeenAt: true } });
  const users = await usersById(members.map((m) => m.userId));
  const rows = [
    ...envOwners.map((u) => ({ user: u, role: 'owner', envOwner: true, totpEnabled: !!members.find((m) => m.userId === u.id)?.totpEnabled, createdAt: null })),
    ...members.filter((m) => !envOwners.some((o) => o.id === m.userId)).map((m) => ({ user: users.get(m.userId) ?? { id: m.userId }, role: m.role, envOwner: false, totpEnabled: m.totpEnabled, createdAt: m.createdAt })),
  ];
  res.json({ items: rows, roles: ROLES, permissions: PERMISSIONS, rolePermissions: ROLE_PERMISSIONS });
});

function mayManage(actor: Role, target: Role): boolean {
  return actor === 'owner' || ROLE_RANK[actor] > ROLE_RANK[target];
}

router.post('/admins', requirePerm('admins.manage'), async (req, res) => {
  const email = str(req.body?.email, 200).toLowerCase();
  const role = str(req.body?.role, 20) as Role;
  if (!ROLES.includes(role)) { res.status(400).json({ error: 'Pick a role.' }); return; }
  if (!mayManage(req.admin!.role, role)) { res.status(403).json({ error: `A ${req.admin!.role} can’t grant the ${role} role.` }); return; }
  const u = await adminPrisma.user.findFirst({ where: { email: { equals: email, mode: 'insensitive' }, deletedAt: null }, select: { id: true } });
  if (!u) { res.status(404).json({ error: 'No Overlay account with that email. They need to sign in once first.' }); return; }
  const before = await adminPrisma.adminMember.findUnique({ where: { userId: u.id }, select: { role: true } });
  if (before && !mayManage(req.admin!.role, before.role as Role)) { res.status(403).json({ error: 'You can’t change this person’s role.' }); return; }
  await adminPrisma.adminMember.upsert({ where: { userId: u.id }, create: { userId: u.id, role, addedBy: req.admin!.userId }, update: { role } });
  auditAdmin(req, 'admin.role', { type: 'user', id: u.id }, before?.role ?? null, role);
  securityEvent('admin_role_changed', u.id, req, { from: before?.role ?? null, to: role, by: req.admin!.userId }, 'warning');
  res.json({ ok: true });
});

router.delete('/admins/:userId', requirePerm('admins.manage'), async (req, res) => {
  const id = String(req.params.userId);
  const m = await adminPrisma.adminMember.findUnique({ where: { userId: id } });
  const target = await adminPrisma.user.findUnique({ where: { id }, select: { email: true } });
  if (target?.email && ownerEmails().includes(target.email.toLowerCase())) { res.status(400).json({ error: 'Owners set in ADMIN_EMAILS can’t be removed here.' }); return; }
  if (!m) { res.json({ ok: true }); return; }
  if (!mayManage(req.admin!.role, m.role as Role)) { res.status(403).json({ error: 'You can’t remove this person.' }); return; }
  if (id === req.admin!.userId) { res.status(400).json({ error: 'You can’t remove yourself.' }); return; }
  await adminPrisma.adminMember.delete({ where: { userId: id } });
  auditAdmin(req, 'admin.remove', { type: 'user', id }, m.role, null);
  securityEvent('admin_removed', id, req, { role: m.role, by: req.admin!.userId }, 'warning');
  res.json({ ok: true });
});

// ── Security centre ────────────────────────────────────────────────────────────
router.get('/security', requirePerm('security.read'), async (req, res) => {
  const skip = skipOf(req);
  const severity = str(req.query.severity, 10);
  const where = { action: 'security' as const, ...(severity ? { metadata: { path: ['severity'], equals: severity } } : {}) };
  const [events, total, staff] = await Promise.all([
    adminPrisma.auditLog.findMany({ where, orderBy: { createdAt: 'desc' }, take: PAGE, skip, select: { id: true, ip: true, metadata: true, createdAt: true, user: { select: who } } }),
    adminPrisma.auditLog.count({ where }),
    adminPrisma.adminMember.findMany({ select: { userId: true } }),
  ]);
  const staffIds = [...new Set([...staff.map((s) => s.userId), ...(await adminPrisma.user.findMany({ where: { email: { in: ownerEmails(), mode: 'insensitive' } }, select: { id: true } })).map((u) => u.id)])];
  const sessions = await adminPrisma.authSession.findMany({
    where: { userId: { in: staffIds }, revokedAt: null, expiresAt: { gt: new Date() } }, orderBy: { createdAt: 'desc' }, take: 100,
    select: { id: true, createdAt: true, expiresAt: true, userAgent: true, ip: true, user: { select: who } },
  });
  const since = new Date(Date.now() - 7 * 86400_000);
  const counts = await adminPrisma.$queryRaw<{ kind: string; n: bigint }[]>`
    SELECT metadata->>'kind' AS kind, COUNT(*) AS n FROM audit_logs WHERE action = 'security' AND "createdAt" >= ${since} GROUP BY 1 ORDER BY 2 DESC`;
  res.json({ items: events, total, skip, take: PAGE, adminSessions: sessions, last7d: counts.map((c) => ({ kind: c.kind, count: Number(c.n) })), settings: await getSetting('security') });
});

router.put('/security/settings', requirePerm('admins.manage'), async (req, res) => {
  if (req.admin!.role !== 'owner') { res.status(403).json({ error: 'Only owners can change security settings.' }); return; }
  const require2fa = !!req.body?.require2fa;
  if (require2fa && !req.admin!.totpEnabled) { res.status(400).json({ error: 'Turn on 2FA for your own account first, so you don’t lock yourself out.' }); return; }
  const { before, after } = await setSetting('security', { require2fa }, req.admin!.userId);
  auditAdmin(req, 'security.settings', { type: 'setting', id: 'security' }, before, after);
  securityEvent('security_settings', req.admin!.userId, req, { require2fa }, 'warning');
  res.json({ ok: true, settings: after });
});

router.delete('/sessions/:id', requirePerm('admins.manage'), async (req, res) => {
  const s = await adminPrisma.authSession.findUnique({ where: { id: String(req.params.id) }, select: { id: true, userId: true, revokedAt: true } });
  if (!s) { res.status(404).json({ error: 'No such session' }); return; }
  if (!s.revokedAt) await adminPrisma.authSession.update({ where: { id: s.id }, data: { revokedAt: new Date() } });
  auditAdmin(req, 'session.revoke', { type: 'session', id: s.id }, 'active', 'revoked', { userId: s.userId });
  securityEvent('session_revoked', s.userId, req, { sessionId: s.id, by: req.admin!.userId });
  res.json({ ok: true });
});

// ── Audit (admin action history with before/after) ─────────────────────────────
router.get('/audit', requirePerm('audit.read'), async (req, res) => {
  const skip = skipOf(req);
  const rawAction = str(req.query.action, 20);
  const action = ['login', 'logout', 'security', 'connect', 'disconnect', 'authorize', 'token_refresh', 'delete', 'admin'].includes(rawAction) ? rawAction : '';
  const actor = str(req.query.actor, 40);
  const q = str(req.query.q, 60);
  const where = {
    ...(action ? { action: action as 'admin' } : {}),
    ...(actor ? { userId: actor } : {}),
    ...(q ? { OR: [{ targetId: { contains: q } }, { metadata: { path: ['what'], string_contains: q } }] } : {}),
  };
  const [items, total] = await Promise.all([
    adminPrisma.auditLog.findMany({ where, orderBy: { createdAt: 'desc' }, take: PAGE, skip, select: { id: true, action: true, targetType: true, targetId: true, ip: true, metadata: true, createdAt: true, user: { select: who } } }),
    adminPrisma.auditLog.count({ where }),
  ]);
  res.json({ items, total, skip, take: PAGE });
});

// ── Feature flags & remote config ──────────────────────────────────────────────
router.get('/flags', requirePerm('flags.read'), async (_req, res) => {
  const flags = await adminPrisma.featureFlag.findMany({ orderBy: { key: 'asc' } });
  const [users, beta] = await Promise.all([adminPrisma.user.count({ where: { deletedAt: null } }), adminPrisma.user.count({ where: { betaTester: true, deletedAt: null } })]);
  res.json({ items: flags, users, betaTesters: beta });
});

router.put('/flags/:key', requirePerm('flags.write'), async (req, res) => {
  const key = String(req.params.key);
  if (!/^[a-z][a-z0-9_.-]{1,48}$/.test(key)) { res.status(400).json({ error: 'Keys are lowercase letters, numbers, _ . - (2–49 chars).' }); return; }
  const b = req.body ?? {};
  const arr = (v: unknown, ok?: string[]) => (Array.isArray(v) ? v.map((x) => String(x).trim()).filter((x) => x && (!ok || ok.includes(x))).slice(0, 500) : []);
  const date = (v: unknown) => (v ? (isNaN(Date.parse(String(v))) ? null : new Date(String(v))) : null);
  const data = {
    enabled: b.enabled !== false, description: str(b.description, 300) || null, killSwitch: !!b.killSwitch,
    rolloutPercent: Math.max(0, Math.min(100, Math.round(Number(b.rolloutPercent ?? 100)))),
    plans: arr(b.plans, ['free', 'pro', 'max']), userIds: arr(b.userIds), betaOnly: !!b.betaOnly, clients: arr(b.clients, ['web', 'mac', 'extension']),
    startsAt: date(b.startsAt), endsAt: date(b.endsAt), updatedBy: req.admin!.userId,
  };
  const before = await adminPrisma.featureFlag.findUnique({ where: { key } });
  const after = await adminPrisma.featureFlag.upsert({ where: { key }, create: { key, ...data }, update: data });
  clearFlagCache();
  auditAdmin(req, before ? 'flag.update' : 'flag.create', { type: 'flag', id: key }, before, after);
  res.json({ ok: true, flag: after });
});

router.post('/flags/:key/kill', requirePerm('flags.write'), async (req, res) => {
  const key = String(req.params.key);
  const before = await adminPrisma.featureFlag.findUnique({ where: { key } });
  if (!before) { res.status(404).json({ error: 'No such flag' }); return; }
  const on = req.body?.on !== false;
  const after = await adminPrisma.featureFlag.update({ where: { key }, data: { killSwitch: on, updatedBy: req.admin!.userId } });
  clearFlagCache();
  auditAdmin(req, on ? 'flag.kill' : 'flag.unkill', { type: 'flag', id: key }, { killSwitch: before.killSwitch }, { killSwitch: on });
  res.json({ ok: true, flag: after });
});

router.delete('/flags/:key', requirePerm('flags.write'), async (req, res) => {
  const key = String(req.params.key);
  const before = await adminPrisma.featureFlag.findUnique({ where: { key } });
  if (before) await adminPrisma.featureFlag.delete({ where: { key } });
  clearFlagCache();
  auditAdmin(req, 'flag.delete', { type: 'flag', id: key }, before, null);
  res.json({ ok: true });
});

/** Preview who a flag reaches: evaluated for one user id (or how many of a sample). */
router.get('/flags/:key/preview', requirePerm('flags.read'), async (req, res) => {
  const f = await adminPrisma.featureFlag.findUnique({ where: { key: String(req.params.key) } });
  if (!f) { res.status(404).json({ error: 'No such flag' }); return; }
  const sample = await adminPrisma.user.findMany({ where: { deletedAt: null }, select: { id: true, plan: true, betaTester: true }, take: 2000, orderBy: { createdAt: 'desc' } });
  const { evaluate } = await import('./flags');
  const reached = sample.filter((u) => evaluate(f, { userId: u.id, plan: u.plan, betaTester: u.betaTester, client: f.clients[0] ?? 'web' })).length;
  res.json({ sample: sample.length, reached, percent: sample.length ? Math.round((reached / sample.length) * 100) : 0, exampleBucket: sample[0] ? bucket(f.key, sample[0].id) : null });
});

router.patch('/users/:id/beta', requirePerm('users.write'), async (req, res) => {
  const id = String(req.params.id);
  const before = await adminPrisma.user.findUnique({ where: { id }, select: { betaTester: true } });
  if (!before) { res.status(404).json({ error: 'No such user' }); return; }
  const on = !!req.body?.on;
  await adminPrisma.user.update({ where: { id }, data: { betaTester: on } });
  clearFlagCache();
  auditAdmin(req, 'user.beta', { type: 'user', id }, before.betaTester, on);
  res.json({ ok: true, betaTester: on });
});

// ── Maintenance & release config ───────────────────────────────────────────────
router.get('/maintenance', requirePerm('overview.read'), async (_req, res) => {
  res.json({ maintenance: await getSetting<Maintenance>('maintenance'), release: await getSetting('release') });
});

router.put('/maintenance', requirePerm('maintenance.write'), async (req, res) => {
  const b = req.body ?? {};
  const value: Maintenance = {
    enabled: !!b.enabled, mode: b.mode === 'full' ? 'full' : 'read_only', message: str(b.message, 500),
    endsAt: b.endsAt && !isNaN(Date.parse(b.endsAt)) ? new Date(b.endsAt).toISOString() : null,
  };
  const { before, after } = await setSetting('maintenance', value, req.admin!.userId);
  auditAdmin(req, 'maintenance', { type: 'setting', id: 'maintenance' }, before, after);
  res.json({ ok: true, maintenance: after });
});

// ── Support centre ─────────────────────────────────────────────────────────────
/** For the console's sidebar badge and new-ticket alerts: tickets waiting on staff, and the newest one. */
router.get('/support/waiting', requirePerm('support.read'), async (_req, res) => {
  const [open, newest] = await Promise.all([
    adminPrisma.supportTicket.count({ where: { status: 'open' } }),
    adminPrisma.supportTicket.findFirst({ orderBy: { number: 'desc' }, select: { id: true, number: true, subject: true, createdAt: true } }),
  ]);
  res.json({ open, newest });
});

router.get('/support', requirePerm('support.read'), async (req, res) => {
  const skip = skipOf(req);
  const status = str(req.query.status, 20);
  const priority = str(req.query.priority, 20);
  const q = str(req.query.q, 80);
  const mine = req.query.mine === '1';
  const where = {
    ...(status === 'active' ? { status: { in: ['open', 'pending'] } } : status ? { status } : {}),
    ...(priority ? { priority } : {}),
    ...(mine ? { assigneeId: req.admin!.userId } : {}),
    ...(q ? { OR: [{ subject: { contains: q, mode: 'insensitive' as const } }, { email: { contains: q, mode: 'insensitive' as const } }, ...(/^\d+$/.test(q) ? [{ number: Number(q) }] : [])] } : {}),
  };
  const [items, total, byStatus, perf] = await Promise.all([
    adminPrisma.supportTicket.findMany({ where, orderBy: [{ updatedAt: 'desc' }], take: PAGE, skip, include: { _count: { select: { messages: true } } } }),
    adminPrisma.supportTicket.count({ where }),
    adminPrisma.supportTicket.groupBy({ by: ['status'], _count: { _all: true } }),
    adminPrisma.$queryRaw<{ first_h: number | null; resolve_h: number | null }[]>`
      SELECT AVG(EXTRACT(EPOCH FROM ("firstResponseAt" - "createdAt")) / 3600)::float AS first_h,
             AVG(EXTRACT(EPOCH FROM ("resolvedAt" - "createdAt")) / 3600)::float AS resolve_h
      FROM support_tickets WHERE "createdAt" > now() - interval '30 days'`,
  ]);
  const users = await usersById(items.flatMap((t) => [t.userId, t.assigneeId]));
  res.json({
    items: items.map((t) => ({ ...t, user: t.userId ? users.get(t.userId) ?? null : null, assignee: t.assigneeId ? users.get(t.assigneeId) ?? null : null })),
    total, skip, take: PAGE,
    stats: { byStatus: Object.fromEntries(byStatus.map((s) => [s.status, s._count._all])), avgFirstResponseHours: perf[0]?.first_h ?? null, avgResolutionHours: perf[0]?.resolve_h ?? null },
  });
});

router.get('/support/:id', requirePerm('support.read'), async (req, res) => {
  const t = await adminPrisma.supportTicket.findUnique({
    where: { id: String(req.params.id) },
    include: { messages: { orderBy: { createdAt: 'asc' }, include: { attachments: { select: { id: true, name: true, mime: true, size: true } } } } },
  });
  if (!t) { res.status(404).json({ error: 'No such ticket' }); return; }
  const users = await usersById([t.userId, t.assigneeId, ...t.messages.map((m) => m.authorId)]);
  const staff = await adminPrisma.adminMember.findMany({ where: { role: { in: ['owner', 'super_admin', 'support'] } }, select: { userId: true, role: true } });
  const staffUsers = await usersById(staff.map((s) => s.userId));
  res.json({
    ticket: { ...t, user: t.userId ? users.get(t.userId) ?? null : null, messages: t.messages.map((m) => ({ ...m, author: m.authorId ? users.get(m.authorId) ?? null : null })) },
    staff: [...staffUsers.values()],
  });
});

type IncomingFile = { name?: unknown; mime?: unknown; data?: unknown };
export function parseAttachments(raw: unknown): { name: string; mime: string; size: number; data: Buffer }[] | string {
  if (!Array.isArray(raw)) return [];
  if (raw.length > 5) return 'At most 5 attachments.';
  const out = [];
  for (const f of raw as IncomingFile[]) {
    const data = Buffer.from(String(f.data || '').replace(/^data:[^,]*,/, ''), 'base64');
    if (!data.length) continue;
    if (data.length > 3 * 1024 * 1024) return 'Each attachment can be up to 3 MB.';
    const mime = String(f.mime || 'application/octet-stream').slice(0, 80);
    if (!/^(image\/(png|jpe?g|gif|webp)|application\/pdf|text\/plain|application\/json|text\/csv|application\/zip)$/.test(mime)) return 'Attach images, PDF, text, CSV, JSON or zip files.';
    out.push({ name: String(f.name || 'file').replace(/[^\w.\- ]/g, '_').slice(0, 120), mime, size: data.length, data });
  }
  return out;
}

router.post('/support/:id/reply', requirePerm('support.write'), async (req, res) => {
  const t = await adminPrisma.supportTicket.findUnique({ where: { id: String(req.params.id) } });
  if (!t) { res.status(404).json({ error: 'No such ticket' }); return; }
  const body = str(req.body?.body, 10_000);
  const internal = !!req.body?.internal;
  const files = parseAttachments(req.body?.attachments);
  if (typeof files === 'string') { res.status(400).json({ error: files }); return; }
  if (!body && !files.length) { res.status(400).json({ error: 'Write a reply.' }); return; }
  await adminPrisma.ticketMessage.create({
    data: { ticketId: t.id, authorId: req.admin!.userId, fromStaff: true, internal, body, attachments: { create: files } },
  });
  const status = internal ? t.status : (req.body?.status && ['open', 'pending', 'resolved', 'closed'].includes(req.body.status) ? req.body.status : 'pending');
  await adminPrisma.supportTicket.update({
    where: { id: t.id },
    data: {
      status, ...(internal || t.firstResponseAt ? {} : { firstResponseAt: new Date() }),
      ...(['resolved', 'closed'].includes(status) && !t.resolvedAt ? { resolvedAt: new Date() } : {}),
      ...(!t.assigneeId && !internal ? { assigneeId: req.admin!.userId } : {}),
    },
  });
  if (!internal && t.userId) {
    await adminPrisma.notification.create({ data: { userId: t.userId, type: 'system', title: `Reply to your ticket #${t.number}`, body: body.slice(0, 180) } }).catch(() => {});
  }
  if (!internal && body) void sendTicketMail('reply', t.id, body); // guests too: mail is their only way to hear back
  auditAdmin(req, internal ? 'ticket.note' : 'ticket.reply', { type: 'ticket', id: t.id }, { status: t.status }, { status });
  res.json({ ok: true });
});

router.patch('/support/:id', requirePerm('support.write'), async (req, res) => {
  const t = await adminPrisma.supportTicket.findUnique({ where: { id: String(req.params.id) } });
  if (!t) { res.status(404).json({ error: 'No such ticket' }); return; }
  const b = req.body ?? {};
  const data: Record<string, unknown> = {};
  if (['open', 'pending', 'resolved', 'closed'].includes(b.status)) {
    data.status = b.status;
    if (['resolved', 'closed'].includes(b.status) && !t.resolvedAt) data.resolvedAt = new Date();
    if (['open', 'pending'].includes(b.status)) data.resolvedAt = null;
  }
  if (['low', 'normal', 'high', 'urgent'].includes(b.priority)) data.priority = b.priority;
  if (['support', 'bug', 'billing', 'account', 'other'].includes(b.category)) data.category = b.category;
  if (b.assigneeId === null || typeof b.assigneeId === 'string') data.assigneeId = b.assigneeId || null;
  const after = await adminPrisma.supportTicket.update({ where: { id: t.id }, data });
  if (after.status !== t.status && ['resolved', 'closed'].includes(after.status)) {
    if (t.userId) await adminPrisma.notification.create({ data: { userId: t.userId, type: 'system', title: `Your ticket #${t.number} is ${after.status}`, body: t.subject.slice(0, 180) } }).catch(() => {});
    void sendTicketMail('resolved', t.id);
  }
  const pick = (x: typeof t) => ({ status: x.status, priority: x.priority, category: x.category, assigneeId: x.assigneeId });
  auditAdmin(req, 'ticket.update', { type: 'ticket', id: t.id }, pick(t), pick(after));
  res.json({ ok: true, ticket: after });
});

router.get('/support/attachments/:id', requirePerm('support.read'), async (req, res) => {
  const a = await adminPrisma.ticketAttachment.findUnique({ where: { id: String(req.params.id) } });
  if (!a) { res.status(404).json({ error: 'Not found' }); return; }
  res.setHeader('Content-Type', a.mime);
  res.setHeader('Content-Disposition', `attachment; filename="${a.name}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.send(Buffer.from(a.data));
});

// ── Feedback ───────────────────────────────────────────────────────────────────
router.get('/feedback', requirePerm('feedback.read'), async (req, res) => {
  const skip = skipOf(req);
  const kind = str(req.query.kind, 20);
  const status = str(req.query.status, 20);
  const q = str(req.query.q, 80);
  const sort = req.query.sort === 'votes' ? { votes: 'desc' as const } : { createdAt: 'desc' as const };
  const where = { ...(kind ? { kind } : {}), ...(status ? { status } : {}), ...(q ? { OR: [{ title: { contains: q, mode: 'insensitive' as const } }, { body: { contains: q, mode: 'insensitive' as const } }] } : {}) };
  const [items, total, trend, ratings] = await Promise.all([
    adminPrisma.feedback.findMany({ where, orderBy: sort, take: PAGE, skip }),
    adminPrisma.feedback.count({ where }),
    adminPrisma.$queryRaw<{ week: Date; kind: string; n: bigint }[]>`
      SELECT date_trunc('week', "createdAt") AS week, kind, COUNT(*) AS n FROM feedback
      WHERE "createdAt" > now() - interval '12 weeks' GROUP BY 1, 2 ORDER BY 1`,
    adminPrisma.$queryRaw<{ avg: number | null; n: bigint; r1: bigint; r2: bigint; r3: bigint; r4: bigint; r5: bigint }[]>`
      SELECT AVG(rating)::float AS avg, COUNT(*) AS n, COUNT(*) FILTER (WHERE rating = 1) r1, COUNT(*) FILTER (WHERE rating = 2) r2,
             COUNT(*) FILTER (WHERE rating = 3) r3, COUNT(*) FILTER (WHERE rating = 4) r4, COUNT(*) FILTER (WHERE rating = 5) r5
      FROM feedback WHERE kind = 'rating'`,
  ]);
  const users = await usersById(items.map((f) => f.userId));
  const r = ratings[0];
  res.json({
    items: items.map((f) => ({ ...f, user: f.userId ? users.get(f.userId) ?? null : null })), total, skip, take: PAGE,
    trend: trend.map((t) => ({ week: t.week, kind: t.kind, count: Number(t.n) })),
    ratings: r ? { average: r.avg, count: Number(r.n), distribution: [r.r1, r.r2, r.r3, r.r4, r.r5].map(Number) } : null,
  });
});

router.patch('/feedback/:id', requirePerm('feedback.write'), async (req, res) => {
  const f = await adminPrisma.feedback.findUnique({ where: { id: String(req.params.id) } });
  if (!f) { res.status(404).json({ error: 'No such feedback' }); return; }
  const b = req.body ?? {};
  const data: { status?: string; adminNote?: string | null } = {};
  if (['new', 'planned', 'in_progress', 'done', 'declined'].includes(b.status)) data.status = b.status;
  if (typeof b.adminNote === 'string') data.adminNote = b.adminNote.slice(0, 2000) || null;
  const after = await adminPrisma.feedback.update({ where: { id: f.id }, data });
  if (data.status && data.status !== f.status && f.userId && f.kind !== 'rating') {
    const label = { planned: 'is planned', in_progress: 'is being worked on', done: 'is done', declined: 'won’t be done for now', new: 'was reopened' }[data.status];
    await adminPrisma.notification.create({ data: { userId: f.userId, type: 'system', title: `Your ${f.kind === 'bug' ? 'bug report' : 'idea'} ${label}`, body: (f.title || f.body).slice(0, 140) } }).catch(() => {});
  }
  auditAdmin(req, 'feedback.update', { type: 'feedback', id: f.id }, { status: f.status, adminNote: f.adminNote }, { status: after.status, adminNote: after.adminNote });
  res.json({ ok: true, feedback: after });
});

router.delete('/feedback/:id', requirePerm('feedback.write'), async (req, res) => {
  const f = await adminPrisma.feedback.findUnique({ where: { id: String(req.params.id) } });
  if (!f) { res.json({ ok: true }); return; }
  await adminPrisma.$transaction([adminPrisma.feedbackVote.deleteMany({ where: { feedbackId: f.id } }), adminPrisma.feedback.delete({ where: { id: f.id } })]);
  auditAdmin(req, 'feedback.delete', { type: 'feedback', id: f.id }, { kind: f.kind, title: f.title, status: f.status }, null);
  res.json({ ok: true });
});

// ── Announcements ──────────────────────────────────────────────────────────────
router.get('/announcements', requirePerm('announce.read'), async (req, res) => {
  const skip = skipOf(req);
  const [items, total] = await Promise.all([
    adminPrisma.announcement.findMany({ orderBy: { createdAt: 'desc' }, take: PAGE, skip }),
    adminPrisma.announcement.count(),
  ]);
  const ids = items.map((a) => a.id);
  const reads = ids.length ? await adminPrisma.$queryRaw<{ id: string; delivered: bigint; read: bigint }[]>`
    SELECT "announcementId" AS id, COUNT(*) AS delivered, COUNT("readAt") AS read FROM notifications
    WHERE "announcementId" = ANY(${ids}) GROUP BY 1` : [];
  const byId = new Map(reads.map((r) => [r.id, r]));
  res.json({ items: items.map((a) => ({ ...a, delivered: Number(byId.get(a.id)?.delivered ?? 0), read: Number(byId.get(a.id)?.read ?? 0) })), total, skip, take: PAGE });
});

router.get('/announcements/audience', requirePerm('announce.read'), async (req, res) => {
  const audience = str(req.query.audience, 10);
  const where = { deletedAt: null, ...(['free', 'pro', 'max'].includes(audience) ? { plan: audience as 'free' } : {}) };
  res.json({ count: await adminPrisma.user.count({ where }) });
});

router.post('/announcements', requirePerm('announce.send'), async (req, res) => {
  const b = req.body ?? {};
  const title = str(b.title, 140);
  const body = str(b.body, 2000) || null;
  const audience = ['all', 'free', 'pro', 'max', 'users'].includes(b.audience) ? b.audience : '';
  if (!title) { res.status(400).json({ error: 'Add a title.' }); return; }
  if (!audience) { res.status(400).json({ error: 'Pick who gets it.' }); return; }
  let userIds: string[] = [];
  if (audience === 'users') {
    const raw = (Array.isArray(b.users) ? b.users : String(b.users || '').split(/[\s,]+/)).map((x: unknown) => String(x).trim()).filter(Boolean).slice(0, 5000);
    const found = await adminPrisma.user.findMany({ where: { deletedAt: null, OR: [{ id: { in: raw } }, { handle: { in: raw.map((r: string) => r.replace(/^@/, '').toLowerCase()) } }, { email: { in: raw, mode: 'insensitive' } }] }, select: { id: true } });
    userIds = found.map((u) => u.id);
    if (!userIds.length) { res.status(400).json({ error: 'None of those people were found (use emails, @handles or ids).' }); return; }
  }
  const scheduledAt = b.scheduledAt && !isNaN(Date.parse(b.scheduledAt)) ? new Date(b.scheduledAt) : null;
  const later = scheduledAt && scheduledAt.getTime() > Date.now() + 30_000;
  const a = await adminPrisma.announcement.create({ data: { title, body, audience, userIds, scheduledAt, status: later ? 'scheduled' : 'draft', createdBy: req.admin!.userId } });
  auditAdmin(req, later ? 'announce.schedule' : 'announce.send', { type: 'announcement', id: a.id }, null, { title, audience, recipients: audience === 'users' ? userIds.length : audience, scheduledAt });
  if (!later) { const n = await deliverAnnouncement(a.id); res.json({ ok: true, id: a.id, recipients: n }); return; }
  res.json({ ok: true, id: a.id, scheduledAt });
});

router.post('/announcements/:id/cancel', requirePerm('announce.send'), async (req, res) => {
  const a = await adminPrisma.announcement.findUnique({ where: { id: String(req.params.id) } });
  if (!a || a.status !== 'scheduled') { res.status(400).json({ error: 'Only scheduled announcements can be cancelled.' }); return; }
  await adminPrisma.announcement.update({ where: { id: a.id }, data: { status: 'canceled' } });
  auditAdmin(req, 'announce.cancel', { type: 'announcement', id: a.id }, 'scheduled', 'canceled');
  res.json({ ok: true });
});

// ── Referrals & coupons ────────────────────────────────────────────────────────
router.get('/growth', requirePerm('growth.read'), async (req, res) => {
  const skip = skipOf(req);
  const status = str(req.query.status, 20);
  const where = status ? { status } : {};
  const [referrals, total, byStatus, top, coupons, redemptions] = await Promise.all([
    adminPrisma.referral.findMany({ where, orderBy: { createdAt: 'desc' }, take: PAGE, skip }),
    adminPrisma.referral.count({ where }),
    adminPrisma.referral.groupBy({ by: ['status'], _count: { _all: true } }),
    adminPrisma.referral.groupBy({ by: ['referrerId'], _count: { _all: true }, orderBy: { _count: { referrerId: 'desc' } }, take: 10 }),
    adminPrisma.coupon.findMany({ orderBy: { createdAt: 'desc' } }),
    adminPrisma.couponRedemption.findMany({ orderBy: { createdAt: 'desc' }, take: 30 }),
  ]);
  const users = await usersById([...referrals.flatMap((r) => [r.referrerId, r.referredId]), ...top.map((t) => t.referrerId), ...redemptions.map((r) => r.userId)]);
  // Converted = the referred person is on a paid or gifted plan now.
  const referred = await adminPrisma.user.findMany({ where: { id: { in: referrals.map((r) => r.referredId) } }, select: { id: true, plan: true } });
  const plan = new Map(referred.map((u) => [u.id, u.plan]));
  const all = byStatus.reduce((s, x) => s + x._count._all, 0);
  const convertedAll = await adminPrisma.$queryRaw<{ n: bigint }[]>`SELECT COUNT(*) AS n FROM referrals r JOIN users u ON u.id = r."referredId" WHERE u.plan <> 'free'`;
  res.json({
    referrals: referrals.map((r) => ({ ...r, referrer: users.get(r.referrerId) ?? null, referred: users.get(r.referredId) ?? null, referredPlan: plan.get(r.referredId) ?? null })),
    total, skip, take: PAGE,
    stats: { total: all, byStatus: Object.fromEntries(byStatus.map((s) => [s.status, s._count._all])), converted: Number(convertedAll[0]?.n ?? 0), conversionRate: all ? Number(convertedAll[0]?.n ?? 0) / all : 0 },
    topReferrers: top.map((t) => ({ user: users.get(t.referrerId) ?? { id: t.referrerId }, count: t._count._all })),
    coupons, redemptions: redemptions.map((r) => ({ ...r, user: users.get(r.userId) ?? null })),
  });
});

router.patch('/referrals/:id', requirePerm('growth.write'), async (req, res) => {
  const r = await adminPrisma.referral.findUnique({ where: { id: String(req.params.id) } });
  if (!r) { res.status(404).json({ error: 'No such referral' }); return; }
  const status = ['signed_up', 'converted', 'rewarded', 'flagged'].includes(req.body?.status) ? req.body.status : null;
  if (!status) { res.status(400).json({ error: 'Bad status' }); return; }
  await adminPrisma.referral.update({ where: { id: r.id }, data: { status, flagReason: status === 'flagged' ? str(req.body?.reason, 200) || 'flagged by admin' : null } });
  auditAdmin(req, 'referral.status', { type: 'referral', id: r.id }, r.status, status);
  res.json({ ok: true });
});

router.put('/coupons/:code', requirePerm('growth.write'), async (req, res) => {
  const code = String(req.params.code).toUpperCase();
  if (!/^[A-Z0-9_-]{3,32}$/.test(code)) { res.status(400).json({ error: 'Codes are 3–32 letters, numbers, _ or -.' }); return; }
  const b = req.body ?? {};
  const kind = ['plan_days', 'percent', 'fixed'].includes(b.kind) ? b.kind : null;
  const value = Math.round(Number(b.value));
  if (!kind || !Number.isFinite(value) || value <= 0) { res.status(400).json({ error: 'Pick a type and a positive value.' }); return; }
  if (kind === 'percent' && value > 100) { res.status(400).json({ error: 'Percent is 1–100.' }); return; }
  if (kind === 'plan_days' && !['pro', 'max'].includes(b.plan)) { res.status(400).json({ error: 'Pick Pro or Max for a plan coupon.' }); return; }
  const date = (v: unknown) => (v && !isNaN(Date.parse(String(v))) ? new Date(String(v)) : null);
  const data = {
    description: str(b.description, 200) || null, kind, value, plan: kind === 'plan_days' ? b.plan : null,
    maxRedemptions: b.maxRedemptions ? Math.max(1, Math.round(Number(b.maxRedemptions))) : null,
    perUserLimit: Math.max(1, Math.round(Number(b.perUserLimit) || 1)), active: b.active !== false, startsAt: date(b.startsAt), expiresAt: date(b.expiresAt),
  };
  const before = await adminPrisma.coupon.findUnique({ where: { code } });
  const after = await adminPrisma.coupon.upsert({ where: { code }, create: { code, ...data, createdBy: req.admin!.userId }, update: data });
  auditAdmin(req, before ? 'coupon.update' : 'coupon.create', { type: 'coupon', id: code }, before, after);
  res.json({ ok: true, coupon: after });
});

router.delete('/coupons/:code', requirePerm('growth.write'), async (req, res) => {
  const code = String(req.params.code).toUpperCase();
  const before = await adminPrisma.coupon.findUnique({ where: { code } });
  if (!before) { res.json({ ok: true }); return; }
  // Keep the history: a used coupon is deactivated rather than deleted.
  if (before.redeemed > 0) await adminPrisma.coupon.update({ where: { code }, data: { active: false } });
  else await adminPrisma.coupon.delete({ where: { code } });
  auditAdmin(req, before.redeemed > 0 ? 'coupon.deactivate' : 'coupon.delete', { type: 'coupon', id: code }, before, null);
  res.json({ ok: true });
});

export { GIFT_PROVIDER };
export default router;
