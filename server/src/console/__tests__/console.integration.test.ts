/*
 * Admin control centre, end to end over HTTP against a real Postgres + Redis (self-skips when they're not
 * reachable). Run locally with:
 *   CONSOLE_TEST_DATABASE_URL=postgresql://postgres@localhost:5433/overlay CONSOLE_TEST_REDIS_URL=redis://localhost:6380 npx vitest run src/console
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import net from 'net';
import type { PrismaClient } from '@prisma/client';

const DB = process.env.CONSOLE_TEST_DATABASE_URL || 'postgresql://postgres@localhost:5433/overlay';
const RD = process.env.CONSOLE_TEST_REDIS_URL || 'redis://localhost:6380';
const port = (u: string, d: number) => Number(new URL(u).port || d);

function reachable(p: number): Promise<boolean> {
  return new Promise((resolve) => {
    const s = new net.Socket(); s.setTimeout(500);
    s.once('connect', () => { s.destroy(); resolve(true); });
    s.once('timeout', () => { s.destroy(); resolve(false); });
    s.once('error', () => resolve(false));
    s.connect(p, '127.0.0.1');
  });
}

let ready = false;
let app: import('express').Application;
let prisma: PrismaClient;
let request: typeof import('supertest');
let sign: (p: { userId: string }) => string;
let signRaw: typeof import('../../utils/jwt').signToken;
const ids: string[] = [];
const tag = Math.random().toString(36).slice(2, 8);

async function mkUser(email: string, extra: Record<string, unknown> = {}) {
  const u = await prisma.user.create({ data: { handle: `c_${tag}_${Math.random().toString(36).slice(2, 7)}`, email, ...extra }, select: { id: true } });
  ids.push(u.id);
  return u.id;
}
const auth = (id: string) => ({ Authorization: `Bearer ${sign({ userId: id })}` });

let owner = '', analyst = '', support = '', customer = '', other = '';

beforeAll(async () => {
  if (!(await reachable(port(DB, 5432))) || !(await reachable(port(RD, 6379)))) return;
  process.env.DATABASE_URL = DB;
  process.env.REDIS_URL = RD;
  process.env.ADMIN_EMAILS = `owner-${tag}@example.com`;
  ready = true;
  request = (await import('supertest')).default;
  prisma = (await import('../../lib/prisma')).default;
  signRaw = (await import('../../utils/jwt')).signToken;
  sign = (p) => signRaw({ ...p, tokenKind: 'session' }, '1h');
  app = (await import('../../app')).createApp();
  owner = await mkUser(`owner-${tag}@example.com`);
  analyst = await mkUser(`analyst-${tag}@example.com`);
  support = await mkUser(`support-${tag}@example.com`);
  customer = await mkUser(`customer-${tag}@example.com`, { createdAt: new Date() });
  other = await mkUser(`other-${tag}@example.com`);
}, 30_000);

afterAll(async () => {
  if (!ready) return;
  await prisma.adminMember.deleteMany({ where: { userId: { in: ids } } });
  await prisma.feedback.deleteMany({ where: { userId: { in: ids } } });
  await prisma.supportTicket.deleteMany({ where: { userId: { in: ids } } });
  await prisma.referral.deleteMany({ where: { referredId: { in: ids } } });
  await prisma.referralCode.deleteMany({ where: { userId: { in: ids } } });
  await prisma.couponRedemption.deleteMany({ where: { userId: { in: ids } } });
  await prisma.coupon.deleteMany({ where: { code: { startsWith: `T${tag.toUpperCase()}` } } });
  await prisma.featureFlag.deleteMany({ where: { key: { startsWith: `t_${tag}` } } });
  await prisma.appSetting.deleteMany({ where: { key: { in: ['maintenance', 'security'] } } });
  await prisma.user.deleteMany({ where: { id: { in: ids } } });
  await prisma.$disconnect();
});

const it_ = (name: string, fn: () => Promise<void>) => it(name, async () => { if (!ready) { expect(true).toBe(true); return; } await fn(); }, 30_000);

describe('RBAC', () => {
  it_('refuses people without a console role', async () => {
    const r = await request(app).get('/api/admin/me').set(auth(customer));
    expect(r.status).toBe(403);
  });

  it_('owners from ADMIN_EMAILS can add staff; staff get only their permissions', async () => {
    const me = await request(app).get('/api/admin/me').set(auth(owner));
    expect(me.status).toBe(200);
    expect(me.body.role).toBe('owner');
    expect((await request(app).post('/api/admin/admins').set(auth(owner)).send({ email: `analyst-${tag}@example.com`, role: 'analyst' })).status).toBe(200);
    expect((await request(app).post('/api/admin/admins').set(auth(owner)).send({ email: `support-${tag}@example.com`, role: 'support' })).status).toBe(200);

    expect((await request(app).get('/api/admin/analytics').set(auth(analyst))).status).toBe(200);
    expect((await request(app).put(`/api/admin/flags/t_${tag}_x`).set(auth(analyst)).send({})).status).toBe(403);
    expect((await request(app).get('/api/admin/support').set(auth(support))).status).toBe(200);
    expect((await request(app).get('/api/admin/analytics').set(auth(support))).status).toBe(403);
    // A support agent can't promote anyone, and nobody but owners can touch roles at their own level.
    expect((await request(app).post('/api/admin/admins').set(auth(support)).send({ email: `other-${tag}@example.com`, role: 'support' })).status).toBe(403);
    // Legacy pages now go through permissions too.
    expect((await request(app).get('/api/admin/overview').set(auth(analyst))).status).toBe(200);
    expect((await request(app).patch(`/api/admin/users/${customer}`).set(auth(analyst)).send({ action: 'gift', amount: 5 })).status).toBe(403);
  });

  it_('records before/after values for admin actions', async () => {
    const r = await request(app).patch(`/api/admin/users/${customer}`).set(auth(owner)).send({ action: 'gift', amount: 7 });
    expect(r.status).toBe(200);
    await new Promise((res) => setTimeout(res, 200));
    const log = await prisma.auditLog.findFirst({ where: { targetId: customer, action: 'admin' }, orderBy: { createdAt: 'desc' } });
    expect((log?.metadata as { before?: { coins?: number } }).before?.coins).toBe(0);
  });
});

describe('2FA', () => {
  it_('setup → enable → console requires the code on a new session', async () => {
    const { totpCode } = await import('../totp');
    const s = await request(app).post('/api/admin/2fa/setup').set(auth(analyst));
    expect(s.status).toBe(200);
    expect(s.body.uri).toMatch(/^otpauth:\/\/totp\//);
    expect((await request(app).post('/api/admin/2fa/enable').set(auth(analyst)).send({ code: '000000' })).status).toBe(400);
    expect((await request(app).post('/api/admin/2fa/enable').set(auth(analyst)).send({ code: totpCode(s.body.secret) })).status).toBe(200);
    // A different token = a different session: blocked until verified.
    const other2 = { Authorization: `Bearer ${signRaw({ userId: analyst, tokenKind: 'session', jti: 'x' }, '2h')}` };
    const blocked = await request(app).get('/api/admin/analytics').set(other2);
    expect(blocked.status).toBe(401);
    expect(blocked.body.need2fa).toBe(true);
    expect((await request(app).post('/api/admin/2fa/verify').set(other2).send({ code: totpCode(s.body.secret) })).status).toBe(200);
    expect((await request(app).get('/api/admin/analytics').set(other2)).status).toBe(200);
  });

  it_('a verified sign-in stays verified after the refresh token rotates', async () => {
    const crypto = await import('crypto');
    const staff = await mkUser(`staff-${tag}@example.com`);
    await prisma.adminMember.create({ data: { userId: staff, role: 'support' } });
    const { totpCode } = await import('../totp');
    const secret = (await request(app).post('/api/admin/2fa/setup').set(auth(staff))).body.secret;
    expect((await request(app).post('/api/admin/2fa/enable').set(auth(staff)).send({ code: totpCode(secret) })).status).toBe(200);
    const familyId = `fam-${tag}`;
    const mk = async (tok: string) => prisma.authSession.create({ data: { userId: staff, familyId, refreshTokenHash: crypto.createHash('sha256').update(tok).digest('hex'), expiresAt: new Date(Date.now() + 86400_000) } });
    await mk(`r1-${tag}`); await mk(`r2-${tag}`);
    const bearer = { Authorization: `Bearer ${signRaw({ userId: staff, tokenKind: 'session', jti: 'rot' }, '2h')}` };
    const first = { ...bearer, Cookie: `cv_refresh=r1-${tag}` };
    const rotated = { ...bearer, Cookie: `cv_refresh=r2-${tag}` };
    expect((await request(app).get('/api/admin/support').set(first)).status).toBe(401);
    expect((await request(app).post('/api/admin/2fa/verify').set(first).send({ code: totpCode(secret) })).status).toBe(200);
    expect((await request(app).get('/api/admin/support').set(rotated)).status).toBe(200);
    // A different sign-in (another family) still has to verify.
    await prisma.authSession.create({ data: { userId: staff, familyId: `fam2-${tag}`, refreshTokenHash: crypto.createHash('sha256').update(`r3-${tag}`).digest('hex'), expiresAt: new Date(Date.now() + 86400_000) } });
    expect((await request(app).get('/api/admin/support').set({ ...bearer, Cookie: `cv_refresh=r3-${tag}` })).status).toBe(401);
  });
});

describe('telemetry + remote config', () => {
  it_('stores whitelisted props only, never content', async () => {
    const r = await request(app).post('/api/telemetry').send({
      source: 'mac', deviceId: `dev-${tag}`, appVersion: '1.7.0', osVersion: 'macOS 15.2',
      events: [
        { name: 'interview_completed', props: { durationSec: 1200, answers: 9, transcript: 'secret words', model: 'qwen2.5:7b' } },
        { name: 'resume_uploaded', props: { pages: 2, resume_text: 'John Doe', file: '/Users/x/cv.pdf' } },
        { name: 'not_a_real_event', props: {} },
        { name: 'crash', props: { kind: 'TypeError', reason: 'boom at /Users/gaurav/app.js for me@x.com' } },
        { name: 'answer_evaluated', props: { mode: 'coding', ok: true, count: 2, score: 4, kind: 'capped', answer_text: 'my secret answer' } },
        { name: 'answer_evaluated', props: { mode: 'coding', ok: false, count: 2 } },
      ],
      ai: [{ provider: 'Ollama', model: 'qwen2.5:7b', ok: true, latencyMs: 900, tokensIn: 300, tokensOut: 120, feature: 'answer' }],
    });
    expect(r.status).toBe(200);
    expect(r.body.stored).toBe(5);
    const ev = await prisma.productEvent.findMany({ where: { deviceId: `dev-${tag}` } });
    const all = JSON.stringify(ev.map((e) => e.props));
    expect(all).not.toMatch(/secret words|John Doe|cv\.pdf|gaurav|me@x\.com|my secret answer/);
    expect(all).toContain('1200');
    await new Promise((res) => setTimeout(res, 1500));
    expect(await prisma.aiRequestLog.count({ where: { model: 'qwen2.5:7b', source: 'mac' } })).toBeGreaterThan(0);
  });

  it_('flags: rollout, plans, allow-list, kill switch; config serves them', async () => {
    const key = `t_${tag}_beta`;
    expect((await request(app).put(`/api/admin/flags/${key}`).set(auth(owner)).send({ rolloutPercent: 0, userIds: [customer] })).status).toBe(200);
    let c = await request(app).get('/api/config').set(auth(customer));
    expect(c.body.flags[key]).toBe(true);
    c = await request(app).get('/api/config').set(auth(other));
    expect(c.body.flags[key]).toBe(false);
    await request(app).post(`/api/admin/flags/${key}/kill`).set(auth(owner)).send({ on: true });
    c = await request(app).get('/api/config').set(auth(customer));
    expect(c.body.flags[key]).toBe(false);
  });

  it_('maintenance: read-only blocks writes, keeps reads, admin and config open', async () => {
    expect((await request(app).put('/api/admin/maintenance').set(auth(owner)).send({ enabled: true, mode: 'read_only', message: 'Back soon' })).status).toBe(200);
    const { clearSettingsCache } = await import('../settings'); clearSettingsCache();
    const w = await request(app).post('/api/feedback').set(auth(customer)).send({ kind: 'rating', rating: 5 });
    expect(w.status).toBe(503);
    expect(w.body.error).toBe('Back soon');
    expect((await request(app).get('/api/config')).body.maintenance.enabled).toBe(true);
    expect((await request(app).get('/api/admin/me').set(auth(owner))).status).toBe(200);
    await request(app).put('/api/admin/maintenance').set(auth(owner)).send({ enabled: false });
    clearSettingsCache();
  });
});

describe('support, feedback, announcements', () => {
  it_('ticket: customer opens, staff replies + internal note, customer never sees the note', async () => {
    const t = await request(app).post('/api/support/tickets').set(auth(customer)).send({
      subject: 'App won’t start', body: 'It crashes', category: 'bug',
      attachments: [{ name: 'log.txt', mime: 'text/plain', data: Buffer.from('hello').toString('base64') }],
    });
    expect(t.status).toBe(201);
    expect((await request(app).post(`/api/admin/support/${t.body.id}/reply`).set(auth(support)).send({ body: 'Internal: looks like #42', internal: true })).status).toBe(200);
    expect((await request(app).post(`/api/admin/support/${t.body.id}/reply`).set(auth(support)).send({ body: 'Try 1.7.1' })).status).toBe(200);
    expect((await request(app).patch(`/api/admin/support/${t.body.id}`).set(auth(support)).send({ priority: 'urgent' })).status).toBe(200);
    const mine = await request(app).get(`/api/support/tickets/${t.body.id}`).set(auth(customer));
    expect(mine.body.ticket.messages.map((m: { body: string }) => m.body)).toEqual(['It crashes', 'Try 1.7.1']);
    const adminView = await request(app).get(`/api/admin/support/${t.body.id}`).set(auth(support));
    expect(adminView.body.ticket.priority).toBe('urgent');
    expect(adminView.body.ticket.firstResponseAt).toBeTruthy();
    expect(adminView.body.ticket.messages).toHaveLength(3);
    // Another customer can't read it.
    expect((await request(app).get(`/api/support/tickets/${t.body.id}`).set(auth(other))).status).toBe(404);
  });

  it_('feedback board + votes + status change notifies the author', async () => {
    const f = await request(app).post('/api/feedback').set(auth(customer)).send({ kind: 'feature', title: 'Dark mode', body: 'Please' });
    expect(f.status).toBe(201);
    const v = await request(app).post(`/api/feedback/${f.body.id}/vote`).set(auth(other));
    expect(v.body).toMatchObject({ voted: true, votes: 2 });
    expect((await request(app).patch(`/api/admin/feedback/${f.body.id}`).set(auth(owner)).send({ status: 'planned' })).status).toBe(200);
    expect(await prisma.notification.count({ where: { userId: customer, title: { contains: 'planned' } } })).toBe(1);
  });

  it_('announcement to selected users is delivered and counted', async () => {
    const a = await request(app).post('/api/admin/announcements').set(auth(owner)).send({ title: 'Hello', audience: 'users', users: `customer-${tag}@example.com, other-${tag}@example.com` });
    expect(a.status).toBe(200);
    expect(a.body.recipients).toBe(2);
    const list = await request(app).get('/api/admin/announcements').set(auth(owner));
    expect(list.body.items.find((x: { id: string }) => x.id === a.body.id).delivered).toBe(2);
    const later = await request(app).post('/api/admin/announcements').set(auth(owner)).send({ title: 'Later', audience: 'pro', scheduledAt: new Date(Date.now() + 3600_000).toISOString() });
    expect(later.body.scheduledAt).toBeTruthy();
    expect((await request(app).post(`/api/admin/announcements/${later.body.id}/cancel`).set(auth(owner))).status).toBe(200);
  });
});

describe('referrals + coupons', () => {
  it_('referral: no self-use, new account rewards the inviter once', async () => {
    const me = await request(app).get('/api/referrals/me').set(auth(other));
    expect(me.body.code).toMatch(/^[A-Z0-9]{6,7}$/);
    expect((await request(app).post('/api/referrals/claim').set(auth(other)).send({ code: me.body.code })).status).toBe(400);
    const c = await request(app).post('/api/referrals/claim').set(auth(customer)).send({ code: me.body.code });
    expect(c.status).toBe(200);
    expect((await request(app).post('/api/referrals/claim').set(auth(customer)).send({ code: me.body.code })).status).toBe(400);
    const g = await request(app).get('/api/admin/growth').set(auth(owner));
    expect(g.body.stats.total).toBeGreaterThan(0);
  });

  it_('plan coupon: grants Max days, respects limits', async () => {
    const code = `T${tag.toUpperCase()}MAX`;
    expect((await request(app).put(`/api/admin/coupons/${code}`).set(auth(owner)).send({ kind: 'plan_days', value: 14, plan: 'max', maxRedemptions: 1 })).status).toBe(200);
    const r = await request(app).post('/api/coupons/redeem').set(auth(customer)).send({ code });
    expect(r.status).toBe(200);
    expect(r.body.plan).toBe('max');
    expect((await prisma.user.findUnique({ where: { id: customer } }))?.plan).toBe('max');
    expect((await request(app).post('/api/coupons/redeem').set(auth(other)).send({ code })).status).toBe(410);
  });
});

describe('insights + exports', () => {
  it_('every insights page answers', async () => {
    // A failed job (BigInt id) must not break the infrastructure page.
    await prisma.jobRun.create({ data: { job: `test_${tag}`, ok: false, durationMs: 5, info: { error: 'boom' } } });
    for (const p of ['/analytics?days=30', '/usage', '/ai', '/versions', '/infra', '/syncs/insights', '/security', '/audit', '/flags', '/growth', '/feedback', '/support', '/admins']) {
      const r = await request(app).get(`/api/admin${p}`).set(auth(owner));
      expect([p, r.status]).toEqual([p, 200]);
    }
    const usage = await request(app).get('/api/admin/usage').set(auth(owner));
    expect(usage.body.totals.interview_completed.events).toBeGreaterThan(0);
    const ai = await request(app).get('/api/admin/ai').set(auth(owner));
    expect(ai.body.models.some((m: { model: string }) => m.model === 'qwen2.5:7b')).toBe(true);
    const coding = ai.body.grading.find((g: { mode: string }) => g.mode === 'coding');
    expect(coding.graded).toBeGreaterThanOrEqual(2);
    expect(coding.unreadable).toBeGreaterThanOrEqual(1);
    expect(coding.capped).toBeGreaterThanOrEqual(1);
    expect(ai.body.scoreHistogram).toHaveLength(11);
    expect(ai.body.scoreHistogram[4]).toBeGreaterThanOrEqual(1);
    const v = await request(app).get('/api/admin/versions').set(auth(owner));
    expect(v.body.versions.some((x: { version: string }) => x.version === '1.7.0')).toBe(true);
  });

  it_('exports CSV, JSON and a valid PDF', async () => {
    const csv = await request(app).get('/api/admin/export/users?format=csv').set(auth(owner));
    expect(csv.status).toBe(200);
    expect(csv.text.split('\n')[0]).toContain('email');
    const json = await request(app).get('/api/admin/export/feedback?format=json').set(auth(owner));
    expect(Array.isArray(JSON.parse(json.text))).toBe(true);
    const pdf = await request(app).get('/api/admin/export/audit?format=pdf').set(auth(owner)).buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = []; res.on('data', (c: Buffer) => chunks.push(c)); res.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect((pdf.body as Buffer).subarray(0, 8).toString()).toBe('%PDF-1.4');
    expect((pdf.body as Buffer).toString('latin1')).toContain('%%EOF');
    expect((await request(app).get('/api/admin/export/users').set(auth(support))).status).toBe(403);
  });
});

describe('interview sync: target role', () => {
  it_('keeps the role the app sends, returns it with the sessions, and leaves it alone when absent', async () => {
    const item = { clientId: `p:${tag}`, kind: 'practice', title: 'Coding practice', mode: 'coding', startedAt: Date.now(), questions: 1, avgScore: 7, rounds: [{ question: 'q', score: 7, seconds: 30 }] };
    expect((await request(app).post('/api/interviews/sync').set(auth(other)).send({ items: [item], role: 'Product Manager' })).status).toBe(200);
    let r = await request(app).get('/api/interviews').set(auth(other));
    expect([r.body.role, r.body.items.length]).toEqual(['Product Manager', 1]);
    expect((await request(app).post('/api/interviews/sync').set(auth(other)).send({ items: [item] })).status).toBe(200); // older app
    expect((await request(app).get('/api/interviews').set(auth(other))).body.role).toBe('Product Manager');
    expect((await request(app).post('/api/interviews/sync').set(auth(other)).send({ items: [], role: '' })).status).toBe(200); // cleared, nothing else new
    r = await request(app).get('/api/interviews').set(auth(other));
    expect([r.body.role, r.body.items.length]).toEqual(['', 1]);
    expect((await request(app).post('/api/interviews/sync').set(auth(other)).send({ items: [], role: 'x'.repeat(121) })).status).toBe(400);
    expect((await request(app).get('/api/interviews').set(auth(customer))).body.role).toBe(''); // someone else's role isn't shared
    await prisma.interviewSession.deleteMany({ where: { userId: other } });
  });
});

describe('support: new-ticket alerts and resolve notices', () => {
  it_('staff see waiting tickets and the newest; resolving tells the customer once', async () => {
    const t = await request(app).post('/api/support/tickets').set(auth(customer)).send({ subject: `Alert test ${tag}`, body: 'help', category: 'support' });
    expect(t.status).toBe(201);
    const w = await request(app).get('/api/admin/support/waiting').set(auth(owner));
    expect(w.status).toBe(200);
    expect(w.body.open).toBeGreaterThanOrEqual(1);
    expect([w.body.newest.number, w.body.newest.subject]).toEqual([t.body.number, `Alert test ${tag}`]);
    // Refused for staff without support access and for customers (401 or 403, depending on the 2FA policy earlier tests set).
    for (const who of [analyst, customer]) expect([401, 403]).toContain((await request(app).get('/api/admin/support/waiting').set(auth(who))).status);

    const notes = () => prisma.notification.findMany({ where: { userId: customer, title: { contains: `#${t.body.number} is` } } });
    expect((await request(app).patch(`/api/admin/support/${t.body.id}`).set(auth(owner)).send({ priority: 'high' })).status).toBe(200);
    expect(await notes()).toHaveLength(0); // no status change, no notice
    expect((await request(app).patch(`/api/admin/support/${t.body.id}`).set(auth(owner)).send({ status: 'resolved' })).status).toBe(200);
    expect((await request(app).patch(`/api/admin/support/${t.body.id}`).set(auth(owner)).send({ status: 'resolved' })).status).toBe(200);
    const n = await notes();
    expect(n.map((x) => x.title)).toEqual([`Your ticket #${t.body.number} is resolved`]);
    expect((await request(app).get(`/api/support/tickets/${t.body.id}`).set(auth(customer))).body.ticket.status).toBe('resolved');
    await prisma.notification.deleteMany({ where: { userId: customer } });
  });
});
