import { describe, it, expect, vi, beforeEach } from 'vitest';
import { sendLoginMail } from '../lifecycleMail.service';

const h = vi.hoisted(() => ({
  sendMail: vi.fn().mockResolvedValue({}),
  user: { email: 'ada@example.com', displayName: 'Ada', createdAt: new Date(), settings: {} as object },
  keys: new Set<string>(),
}));
vi.mock('../../lib/mailTransport', () => ({ createMailTransport: () => ({ sendMail: h.sendMail }) }));
vi.mock('../../config/env', async (orig) => ({ ...(await orig<object>()), env: { ...(await orig<{ env: object }>()).env, SMTP_PASS: 're_x' } }));
vi.mock('../../lib/prisma', () => ({ adminPrisma: { user: { findUnique: vi.fn(async () => h.user) } } }));
vi.mock('../../lib/redis', () => ({
  redis: { set: vi.fn(async (k: string) => (h.keys.has(k) ? null : (h.keys.add(k), 'OK'))), del: vi.fn() },
}));

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/130';

describe('sendLoginMail', () => {
  beforeEach(() => { h.sendMail.mockClear(); h.keys.clear(); });

  it('sends the welcome mail to a brand-new account', async () => {
    h.user.createdAt = new Date();
    await sendLoginMail('u1', UA);
    expect(h.sendMail.mock.calls[0][0].subject).toBe('Welcome to Overlay');
  });

  it('sends a sign-in alert to an existing account, once a minute at most', async () => {
    h.user.createdAt = new Date(Date.now() - 86400_000);
    await sendLoginMail('u1', UA);
    await sendLoginMail('u1', UA);
    expect(h.sendMail).toHaveBeenCalledTimes(1);
    expect(h.sendMail.mock.calls[0][0].subject).toBe('You signed in to Overlay');
    expect(h.sendMail.mock.calls[0][0].to).toBe('ada@example.com');
  });

  it('sends no sign-in alert when the person turned them off in Settings', async () => {
    h.user.createdAt = new Date(Date.now() - 86400_000);
    h.user.settings = { notifications: { signInAlerts: false } };
    await sendLoginMail('u2', UA);
    expect(h.sendMail).not.toHaveBeenCalled();
    h.user.settings = {};
  });
});
