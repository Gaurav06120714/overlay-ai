// Public / signed-in endpoints that feed the control centre: telemetry, remote config, support tickets,
// feedback board, referrals and coupons. Mounted at /api in app.ts.
import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import { adminPrisma } from '../lib/prisma';
import { requireAuth, optionalAuth } from '../middlewares/auth.middleware';
import { rateLimit } from '../middlewares/rateLimit.middleware';
import logger from '../lib/logger';
import { recordEvents, countryOf, recordActivityDay } from './telemetry';
import { recordAiUsage } from './aiUsage';
import { flagsFor } from './flags';
import { getSetting, Maintenance, Release } from './settings';
import { parseAttachments } from './manage.routes';
import { GIFT_PROVIDER } from '../services/plan.service';
import { sendTicketMail } from '../services/ticketMail.service';

const router = Router();
const str = (v: unknown, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const label = (v: unknown, max = 64) => (typeof v === 'string' && /^[\w.\-:/@+ ]{1,64}$/.test(v) ? v.slice(0, max) : null);

// ── Telemetry (Mac app, website) ──────────────────────────────────────────────
router.post('/telemetry', rateLimit({ windowSec: 60, max: 120, keyPrefix: 'telemetry' }), optionalAuth, async (req: Request, res: Response) => {
  const b = req.body ?? {};
  const source = ['mac', 'web', 'extension'].includes(b.source) ? b.source : 'web';
  const meta = { userId: req.user?.userId ?? null, deviceId: label(b.deviceId), source, appVersion: label(b.appVersion, 24), osVersion: label(b.osVersion, 32), country: countryOf(req) };
  try {
    const stored = Array.isArray(b.events) ? await recordEvents(b.events, meta) : 0;
    let ai = 0;
    if (Array.isArray(b.ai)) {
      for (const a of b.ai.slice(0, 50)) {
        const provider = label(a?.provider, 40); const model = label(a?.model, 80);
        if (!provider || !model) continue;
        recordAiUsage({ provider, model, source: 'mac', feature: label(a.feature, 40), userId: meta.userId, ok: !!a.ok,
          latencyMs: Math.min(600_000, Math.max(0, Number(a.latencyMs) || 0)), tokensIn: Math.min(1e7, Number(a.tokensIn) || 0),
          tokensOut: Math.min(1e7, Number(a.tokensOut) || 0), errorCode: label(a.errorCode, 40) });
        ai++;
      }
    }
    if (meta.userId) recordActivityDay(meta.userId, req);
    res.json({ ok: true, stored, ai });
  } catch (err) {
    logger.warn({ err }, 'telemetry failed');
    res.status(202).json({ ok: false }); // never make a client retry-storm over analytics
  }
});

// ── Remote config: flags, maintenance, release info ───────────────────────────
router.get('/config', optionalAuth, async (req, res) => {
  const client = ['web', 'mac', 'extension'].includes(String(req.query.client)) ? String(req.query.client) : 'web';
  let plan: string | null = null; let betaTester = false;
  if (req.user?.userId) {
    const u = await adminPrisma.user.findUnique({ where: { id: req.user.userId }, select: { plan: true, betaTester: true } }).catch(() => null);
    plan = u?.plan ?? null; betaTester = !!u?.betaTester;
  }
  const [flags, maintenance, release] = await Promise.all([
    flagsFor({ userId: req.user?.userId, plan, betaTester, client }),
    getSetting<Maintenance>('maintenance'),
    getSetting<Release>('release'),
  ]);
  res.setHeader('Cache-Control', 'private, max-age=30');
  res.json({
    flags,
    maintenance: maintenance.enabled ? { enabled: true, mode: maintenance.mode, message: maintenance.message, endsAt: maintenance.endsAt ?? null } : { enabled: false },
    release: { latestVersion: release.latestVersion ?? null, minVersion: release.minVersion ?? null, downloadUrl: release.downloadUrl ?? null, notes: release.notes ?? null },
  });
});

// ── Support tickets (customer side) ───────────────────────────────────────────
const ticketLimiter = rateLimit({ windowSec: 3600, max: 10, keyPrefix: 'support-create' });

router.post('/support/tickets', ticketLimiter, optionalAuth, async (req, res) => {
  const b = req.body ?? {};
  const subject = str(b.subject, 160);
  const body = str(b.body, 10_000);
  const userId = req.user?.userId ?? null;
  let email = str(b.email, 200).toLowerCase() || null;
  if (userId) email = (await adminPrisma.user.findUnique({ where: { id: userId }, select: { email: true } }))?.email ?? email;
  if (!subject || !body) { res.status(400).json({ error: 'Add a subject and describe the problem.' }); return; }
  if (!userId && (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))) { res.status(400).json({ error: 'Add your email so we can reply.' }); return; }
  const files = parseAttachments(b.attachments);
  if (typeof files === 'string') { res.status(400).json({ error: files }); return; }
  const category = ['support', 'bug', 'billing', 'account', 'other'].includes(b.category) ? b.category : 'support';
  const t = await adminPrisma.supportTicket.create({
    data: {
      userId, email, subject, category, priority: category === 'billing' ? 'high' : 'normal', source: ['mac', 'web', 'extension'].includes(b.source) ? b.source : 'web',
      appVersion: label(b.appVersion, 24), messages: { create: { authorId: userId, body, attachments: { create: files } } },
    },
  });
  void sendTicketMail('received', t.id);
  res.status(201).json({ ok: true, id: t.id, number: t.number });
});

router.get('/support/tickets', requireAuth, async (req, res) => {
  const items = await adminPrisma.supportTicket.findMany({
    where: { userId: req.user!.userId }, orderBy: { updatedAt: 'desc' }, take: 50,
    select: { id: true, number: true, subject: true, status: true, category: true, createdAt: true, updatedAt: true },
  });
  res.json({ items });
});

router.get('/support/tickets/:id', requireAuth, async (req, res) => {
  const t = await adminPrisma.supportTicket.findFirst({
    where: { id: String(req.params.id), userId: req.user!.userId },
    include: { messages: { where: { internal: false }, orderBy: { createdAt: 'asc' }, include: { attachments: { select: { id: true, name: true, mime: true, size: true } } } } },
  });
  if (!t) { res.status(404).json({ error: 'Not found' }); return; }
  res.json({ ticket: { ...t, assigneeId: undefined, messages: t.messages.map((m) => ({ id: m.id, fromStaff: m.fromStaff, body: m.body, createdAt: m.createdAt, attachments: m.attachments })) } });
});

router.post('/support/tickets/:id/messages', requireAuth, rateLimit({ windowSec: 600, max: 20, keyPrefix: 'support-reply' }), async (req, res) => {
  const t = await adminPrisma.supportTicket.findFirst({ where: { id: String(req.params.id), userId: req.user!.userId } });
  if (!t) { res.status(404).json({ error: 'Not found' }); return; }
  const body = str(req.body?.body, 10_000);
  const files = parseAttachments(req.body?.attachments);
  if (typeof files === 'string') { res.status(400).json({ error: files }); return; }
  if (!body && !files.length) { res.status(400).json({ error: 'Write a message.' }); return; }
  await adminPrisma.ticketMessage.create({ data: { ticketId: t.id, authorId: req.user!.userId, body, attachments: { create: files } } });
  await adminPrisma.supportTicket.update({ where: { id: t.id }, data: { status: 'open', resolvedAt: null } });
  res.json({ ok: true });
});

router.get('/support/attachments/:id', requireAuth, async (req, res) => {
  const a = await adminPrisma.ticketAttachment.findUnique({ where: { id: String(req.params.id) }, include: { message: { select: { internal: true, ticket: { select: { userId: true } } } } } });
  if (!a || a.message.internal || a.message.ticket.userId !== req.user!.userId) { res.status(404).json({ error: 'Not found' }); return; }
  res.setHeader('Content-Type', a.mime);
  res.setHeader('Content-Disposition', `attachment; filename="${a.name}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.send(Buffer.from(a.data));
});

// ── Feedback & voting ─────────────────────────────────────────────────────────
router.post('/feedback', rateLimit({ windowSec: 3600, max: 20, keyPrefix: 'feedback' }), optionalAuth, async (req, res) => {
  const b = req.body ?? {};
  const kind = ['rating', 'feature', 'bug', 'other'].includes(b.kind) ? b.kind : null;
  if (!kind) { res.status(400).json({ error: 'Pick a type.' }); return; }
  const rating = kind === 'rating' ? Math.round(Number(b.rating)) : null;
  if (kind === 'rating' && !(rating! >= 1 && rating! <= 5)) { res.status(400).json({ error: 'Rate 1 to 5.' }); return; }
  if (kind !== 'rating' && !req.user) { res.status(401).json({ error: 'Sign in to post ideas and bug reports.' }); return; }
  const body = str(b.body, 5000);
  const title = str(b.title, 140) || null;
  if (kind !== 'rating' && (!title || !body)) { res.status(400).json({ error: 'Add a title and a description.' }); return; }
  const f = await adminPrisma.feedback.create({ data: {
    userId: req.user?.userId ?? null, kind, rating, title, body: body || '', source: ['mac', 'web', 'extension'].includes(b.source) ? b.source : 'web', appVersion: label(b.appVersion, 24),
    votes: kind === 'feature' && req.user ? 1 : 0,
  } });
  if (kind === 'feature' && req.user) await adminPrisma.feedbackVote.create({ data: { feedbackId: f.id, userId: req.user.userId } }).catch(() => {});
  res.status(201).json({ ok: true, id: f.id });
});

router.get('/feedback/board', optionalAuth, async (req, res) => {
  const kind = req.query.kind === 'bug' ? 'bug' : 'feature';
  const items = await adminPrisma.feedback.findMany({
    where: { kind, status: { not: 'declined' } }, orderBy: [{ votes: 'desc' }, { createdAt: 'desc' }], take: 100,
    select: { id: true, title: true, body: true, status: true, votes: true, createdAt: true, adminNote: true },
  });
  const mine = req.user ? new Set((await adminPrisma.feedbackVote.findMany({ where: { userId: req.user.userId, feedbackId: { in: items.map((i) => i.id) } }, select: { feedbackId: true } })).map((v) => v.feedbackId)) : new Set<string>();
  res.json({ items: items.map((i) => ({ ...i, voted: mine.has(i.id) })) });
});

router.post('/feedback/:id/vote', requireAuth, rateLimit({ windowSec: 60, max: 30, keyPrefix: 'feedback-vote' }), async (req, res) => {
  const id = String(req.params.id);
  const f = await adminPrisma.feedback.findUnique({ where: { id }, select: { id: true, kind: true } });
  if (!f || f.kind === 'rating') { res.status(404).json({ error: 'Not found' }); return; }
  const userId = req.user!.userId;
  const existing = await adminPrisma.feedbackVote.findUnique({ where: { feedbackId_userId: { feedbackId: id, userId } } });
  if (existing) {
    await adminPrisma.$transaction([adminPrisma.feedbackVote.delete({ where: { feedbackId_userId: { feedbackId: id, userId } } }), adminPrisma.feedback.update({ where: { id }, data: { votes: { decrement: 1 } } })]);
  } else {
    await adminPrisma.$transaction([adminPrisma.feedbackVote.create({ data: { feedbackId: id, userId } }), adminPrisma.feedback.update({ where: { id }, data: { votes: { increment: 1 } } })]);
  }
  const after = await adminPrisma.feedback.findUnique({ where: { id }, select: { votes: true } });
  res.json({ ok: true, voted: !existing, votes: after?.votes ?? 0 });
});

// ── Referrals ─────────────────────────────────────────────────────────────────
async function codeFor(userId: string): Promise<string> {
  const existing = await adminPrisma.referralCode.findUnique({ where: { userId } });
  if (existing) return existing.code;
  for (let i = 0; i < 5; i++) {
    const code = crypto.randomBytes(5).toString('base64url').replace(/[-_]/g, '').toUpperCase().slice(0, 7);
    if (code.length < 6) continue;
    try { return (await adminPrisma.referralCode.create({ data: { code, userId } })).code; } catch { /* collision: try again */ }
  }
  throw new Error('could not create referral code');
}

router.get('/referrals/me', requireAuth, async (req, res) => {
  const userId = req.user!.userId;
  const code = await codeFor(userId);
  const refs = await adminPrisma.referral.findMany({ where: { referrerId: userId }, select: { status: true } });
  const rc = await adminPrisma.referralCode.findUnique({ where: { code }, select: { rewardCoins: true } });
  res.json({
    code, link: `${process.env.NEXT_PUBLIC_APP_URL || 'https://overlayai.dev'}/login?ref=${code}`, rewardCoins: rc?.rewardCoins ?? 500,
    joined: refs.length, rewarded: refs.filter((r) => r.status === 'rewarded' || r.status === 'converted').length,
  });
});

/** Abuse rules: only new accounts (7 days), once per account, never yourself, and suspicious IP patterns are held. */
router.post('/referrals/claim', requireAuth, rateLimit({ windowSec: 3600, max: 10, keyPrefix: 'ref-claim' }), async (req, res) => {
  const userId = req.user!.userId;
  const code = str(req.body?.code, 20).toUpperCase();
  const rc = code ? await adminPrisma.referralCode.findUnique({ where: { code } }) : null;
  if (!rc) { res.status(404).json({ error: 'That invite code doesn’t exist.' }); return; }
  if (rc.userId === userId) { res.status(400).json({ error: 'You can’t use your own invite code.' }); return; }
  const me = await adminPrisma.user.findUnique({ where: { id: userId }, select: { createdAt: true } });
  if (!me || Date.now() - me.createdAt.getTime() > 7 * 86400_000) { res.status(400).json({ error: 'Invite codes are for new accounts (first 7 days).' }); return; }
  if (await adminPrisma.referral.findUnique({ where: { referredId: userId } })) { res.status(400).json({ error: 'You’ve already used an invite code.' }); return; }

  const ip = req.ip || null;
  const reasons: string[] = [];
  if (ip) {
    const referrerSameIp = await adminPrisma.authSession.count({ where: { userId: rc.userId, ip, createdAt: { gte: new Date(Date.now() - 30 * 86400_000) } } });
    if (referrerSameIp) reasons.push('same IP as the inviter');
    const ipClaims = await adminPrisma.referral.count({ where: { ip, createdAt: { gte: new Date(Date.now() - 86400_000) } } });
    if (ipClaims >= 3) reasons.push(`${ipClaims + 1} claims from one IP in 24 h`);
  }
  const perReferrerToday = await adminPrisma.referral.count({ where: { referrerId: rc.userId, createdAt: { gte: new Date(Date.now() - 86400_000) } } });
  if (perReferrerToday >= 20) reasons.push('more than 20 invites in a day');

  const flagged = reasons.length > 0;
  await adminPrisma.$transaction([
    adminPrisma.referral.create({ data: { code, referrerId: rc.userId, referredId: userId, ip, status: flagged ? 'flagged' : 'rewarded', flagReason: flagged ? reasons.join('; ') : null } }),
    ...(flagged ? [] : [
      adminPrisma.user.update({ where: { id: rc.userId }, data: { coins: { increment: rc.rewardCoins } } }),
      adminPrisma.notification.create({ data: { userId: rc.userId, type: 'system', title: `🎉 A friend joined with your invite: +${rc.rewardCoins} coins`, body: 'Thanks for spreading the word.' } }),
    ]),
  ]);
  res.json({ ok: true, held: flagged });
});

// ── Coupons ───────────────────────────────────────────────────────────────────
router.post('/coupons/redeem', requireAuth, rateLimit({ windowSec: 3600, max: 10, keyPrefix: 'coupon' }), async (req, res) => {
  const userId = req.user!.userId;
  const code = str(req.body?.code, 32).toUpperCase();
  const c = code ? await adminPrisma.coupon.findUnique({ where: { code } }) : null;
  const now = new Date();
  if (!c || !c.active || (c.startsAt && now < c.startsAt) || (c.expiresAt && now >= c.expiresAt)) { res.status(404).json({ error: 'That code isn’t valid.' }); return; }
  if (c.maxRedemptions && c.redeemed >= c.maxRedemptions) { res.status(410).json({ error: 'That code has been used up.' }); return; }
  if (c.kind !== 'plan_days') { res.status(400).json({ error: 'This code is a checkout discount; it applies when you buy a plan.' }); return; }
  const mine = await adminPrisma.couponRedemption.count({ where: { code, userId } });
  if (mine >= c.perUserLimit) { res.status(400).json({ error: 'You’ve already used this code.' }); return; }
  const ip = req.ip || null;
  if (ip && (await adminPrisma.couponRedemption.count({ where: { ip, createdAt: { gte: new Date(Date.now() - 86400_000) } } })) >= 5) {
    res.status(429).json({ error: 'Too many codes redeemed from this network today.' }); return;
  }
  const sub = await adminPrisma.subscription.findUnique({ where: { userId } });
  if (sub && sub.provider !== GIFT_PROVIDER && ['active', 'trialing'].includes(sub.status)) { res.status(400).json({ error: 'You already have a paid plan.' }); return; }
  const plan = c.plan === 'max' ? 'max' : 'pro';
  const base = sub?.provider === GIFT_PROVIDER && sub.status === 'active' && sub.currentPeriodEnd && sub.currentPeriodEnd > now ? sub.currentPeriodEnd : now;
  if (sub?.provider === GIFT_PROVIDER && sub.status === 'active' && !sub.currentPeriodEnd) { res.status(400).json({ error: 'You already have this plan with no end date.' }); return; }
  const end = new Date(base.getTime() + c.value * 86400_000);
  // Atomic use count: a race can't push past maxRedemptions.
  const claimed = await adminPrisma.coupon.updateMany({ where: { code, ...(c.maxRedemptions ? { redeemed: { lt: c.maxRedemptions } } : {}) }, data: { redeemed: { increment: 1 } } });
  if (!claimed.count) { res.status(410).json({ error: 'That code has been used up.' }); return; }
  const keepHigher = sub?.provider === GIFT_PROVIDER && sub.status === 'active' && sub.plan === 'max' ? 'max' : plan;
  const data = { provider: GIFT_PROVIDER, providerRef: `coupon:${code}`, plan: keepHigher, status: 'active' as const, currentPeriodEnd: end, canceledAt: null, metadata: { coupon: code } };
  await adminPrisma.$transaction([
    adminPrisma.couponRedemption.create({ data: { code, userId, ip } }),
    adminPrisma.user.update({ where: { id: userId }, data: { plan: keepHigher as 'pro' | 'max' } }),
    adminPrisma.subscription.upsert({ where: { userId }, create: { userId, ...data }, update: data }),
    adminPrisma.notification.create({ data: { userId, type: 'system', title: `🎁 Overlay ${keepHigher === 'max' ? 'Max' : 'Pro'} until ${end.toDateString()}`, body: `Code ${code} redeemed.` } }),
  ]);
  res.json({ ok: true, plan: keepHigher, until: end });
});

export default router;
