import { describe, it, expect, vi, beforeEach } from 'vitest';
import { sendReleaseMails, RELEASE } from '../lifecycleMail.service';

const h = vi.hoisted(() => ({
  sendMail: vi.fn().mockResolvedValue({}),
  users: {} as Record<string, { email: string; displayName: string; settings: object }>,
  keys: new Map<string, string>(),
}));
vi.mock('../../lib/mailTransport', () => ({ createMailTransport: () => ({ sendMail: h.sendMail }) }));
vi.mock('../../config/env', async (orig) => ({ ...(await orig<object>()), env: { ...(await orig<{ env: object }>()).env, SMTP_PASS: 're_x' } }));
vi.mock('../../lib/prisma', () => ({
  adminPrisma: { user: {
    findMany: vi.fn(async () => Object.keys(h.users).map((id) => ({ id }))),
    findUnique: vi.fn(async ({ where }: { where: { id: string } }) => h.users[where.id]),
  } },
}));
vi.mock('../../lib/redis', () => {
  const multi = () => { const m = { incr: (k: string) => (h.keys.set(k, String(Number(h.keys.get(k) || 0) + 1)), m), expire: () => m, exec: async () => [] }; return m; };
  return { redis: {
    set: vi.fn(async (k: string) => (h.keys.has(k) ? null : (h.keys.set(k, '1'), 'OK'))),
    get: vi.fn(async (k: string) => h.keys.get(k) ?? null),
    del: vi.fn(), multi,
  } };
});

describe('sendReleaseMails', () => {
  beforeEach(() => {
    h.sendMail.mockClear(); h.keys.clear();
    h.users = {
      a: { email: 'a@example.com', displayName: 'Ada', settings: {} },
      b: { email: 'b@example.com', displayName: 'Bob', settings: { notifications: { productUpdates: false } } },
    };
  });

  it('waits until the release\'s first sending day', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`${RELEASE.sendFrom}T00:00:00Z`).getTime() - 1);
    expect(await sendReleaseMails()).toBe(0);
    vi.useRealTimers();
  });

  it('mails everyone who wants updates, once per release', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`${RELEASE.sendFrom}T15:00:00Z`));
    expect(await sendReleaseMails()).toBe(1);
    expect(h.sendMail.mock.calls[0][0]).toMatchObject({ to: 'a@example.com', subject: RELEASE.subject });
    expect(h.sendMail.mock.calls[0][0].html).toContain(`Overlay ${RELEASE.id}`);
    expect(await sendReleaseMails()).toBe(0);
    const { adminPrisma } = await import('../../lib/prisma');
    expect(vi.mocked(adminPrisma.user.findMany).mock.calls[0][0]).toMatchObject({ where: { createdAt: { lt: new Date(RELEASE.releasedAt) } } });
    vi.useRealTimers();
  });

  it('stops at the daily budget', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`${RELEASE.sendFrom}T15:00:00Z`));
    h.keys.set(`mail3:release:day:${RELEASE.sendFrom}`, '80');
    expect(await sendReleaseMails()).toBe(0);
    expect(h.sendMail).not.toHaveBeenCalled();
    vi.useRealTimers();
  });
});
