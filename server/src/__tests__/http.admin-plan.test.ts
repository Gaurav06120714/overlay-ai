import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

const db = vi.hoisted(() => ({
  user: { findUnique: vi.fn(), update: vi.fn((a: unknown) => ({ op: 'user.update', a })) },
  subscription: {
    upsert: vi.fn((a: unknown) => ({ op: 'sub.upsert', a })),
    updateMany: vi.fn((a: unknown) => ({ op: 'sub.updateMany', a })),
    findUnique: vi.fn(), update: vi.fn((a: unknown) => ({ op: 'sub.update', a })), findMany: vi.fn(),
  },
  notification: { create: vi.fn((a: unknown) => ({ op: 'notif', a })) },
  auditLog: { create: vi.fn().mockResolvedValue({}) },
  adminMember: { findUnique: vi.fn().mockResolvedValue(null) },
  appSetting: { findUnique: vi.fn().mockResolvedValue(null) },
  $transaction: vi.fn().mockResolvedValue([]),
}));
vi.mock('../lib/prisma', () => ({ default: db, adminPrisma: db }));
vi.mock('../middlewares/auth.middleware', () => ({
  requireAuth: (req: any, _res: any, next: any) => { req.user = { userId: 'owner-1' }; next(); },
}));
vi.mock('../lib/bans', () => ({ setBanned: vi.fn() }));
vi.mock('../services/extension-session.service', () => ({ revokeAllExtensionSessions: vi.fn() }));

import router from '../routes/admin.routes';
import { expireGiftIfDue } from '../services/plan.service';

const app = express();
app.use(express.json());
app.use('/admin', router);

beforeEach(() => {
  vi.clearAllMocks();
  process.env.ADMIN_EMAILS = 'owner@example.com';
  db.user.findUnique.mockImplementation(({ where }: any) =>
    Promise.resolve(where.id === 'owner-1' ? { id: 'owner-1', email: 'owner@example.com' } : { id: where.id, email: 'u@example.com' }));
});

describe('admin: gift a plan', () => {
  it('gifts Max for 3 months with an end date, a notification and an audit entry', async () => {
    const res = await request(app).patch('/admin/users/u-2').send({ action: 'plan', plan: 'max', months: 3 });
    expect(res.status).toBe(200);
    expect(res.body.plan).toBe('max');
    const until = new Date(res.body.until).getTime();
    expect(until).toBeGreaterThan(Date.now() + 85 * 86400_000);
    expect(until).toBeLessThan(Date.now() + 95 * 86400_000);
    expect(db.user.update).toHaveBeenCalledWith({ where: { id: 'u-2' }, data: { plan: 'max' } });
    const up = (db.subscription.upsert.mock.calls[0][0] as any);
    expect(up.update).toMatchObject({ provider: 'gift', plan: 'max', status: 'active' });
    expect((db.notification.create.mock.calls[0][0] as any).data.title).toContain('Overlay Max for 3 months');
    expect(db.auditLog.create).toHaveBeenCalled();
  });

  it('gifts Pro forever (no end date)', async () => {
    const res = await request(app).patch('/admin/users/u-2').send({ action: 'plan', plan: 'pro', months: 0 });
    expect(res.status).toBe(200);
    expect(res.body.until).toBeNull();
    expect((db.subscription.upsert.mock.calls[0][0] as any).update.currentPeriodEnd).toBeNull();
  });

  it('moves someone back to Free and ends only the gifted subscription', async () => {
    const res = await request(app).patch('/admin/users/u-2').send({ action: 'plan', plan: 'free' });
    expect(res.status).toBe(200);
    expect(db.user.update).toHaveBeenCalledWith({ where: { id: 'u-2' }, data: { plan: 'free' } });
    expect((db.subscription.updateMany.mock.calls[0][0] as any).where).toMatchObject({ provider: 'gift', status: 'active' });
  });

  it('rejects unknown plans and bad lengths', async () => {
    expect((await request(app).patch('/admin/users/u-2').send({ action: 'plan', plan: 'gold' })).status).toBe(400);
    expect((await request(app).patch('/admin/users/u-2').send({ action: 'plan', plan: 'pro', months: 99 })).status).toBe(400);
  });

  it('is refused for non-owners', async () => {
    db.user.findUnique.mockResolvedValue({ id: 'owner-1', email: 'someone@else.com' });
    expect((await request(app).patch('/admin/users/u-2').send({ action: 'plan', plan: 'max' })).status).toBe(403);
  });
});

describe('gift expiry', () => {
  it('ends a gift whose date has passed', async () => {
    db.subscription.findUnique.mockResolvedValue({ provider: 'gift', status: 'active', currentPeriodEnd: new Date(Date.now() - 1000) });
    expect(await expireGiftIfDue('u-2')).toBe(true);
    expect(db.user.update).toHaveBeenCalledWith({ where: { id: 'u-2' }, data: { plan: 'free' } });
  });
  it('keeps a running gift, a forever gift, and paid plans', async () => {
    for (const sub of [
      { provider: 'gift', status: 'active', currentPeriodEnd: new Date(Date.now() + 86400_000) },
      { provider: 'gift', status: 'active', currentPeriodEnd: null },
      { provider: 'stripe', status: 'active', currentPeriodEnd: new Date(Date.now() - 1000) },
    ]) {
      db.subscription.findUnique.mockResolvedValue(sub);
      expect(await expireGiftIfDue('u-2')).toBe(false);
    }
  });
});
