import { describe, it, expect, vi, beforeEach } from 'vitest';

const sendMail = vi.fn().mockResolvedValue({});
const user = { email: 'ada@example.com', displayName: 'Ada', createdAt: new Date() };
vi.mock('../../lib/mailTransport', () => ({ createMailTransport: () => ({ sendMail }) }));
vi.mock('../../config/env', async (orig) => ({ ...(await orig<object>()), env: { ...(await orig<{ env: object }>()).env, SMTP_PASS: 're_x' } }));
vi.mock('../../lib/prisma', () => ({ adminPrisma: { user: { findUnique: vi.fn(async () => user) } } }));
const keys = new Set<string>();
vi.mock('../../lib/redis', () => ({
  redis: { set: vi.fn(async (k: string) => (keys.has(k) ? null : (keys.add(k), 'OK'))), del: vi.fn() },
}));

const { sendLoginMail } = await import('../lifecycleMail.service');

describe('sendLoginMail', () => {
  beforeEach(() => { sendMail.mockClear(); keys.clear(); });

  it('sends the welcome mail to a brand-new account', async () => {
    user.createdAt = new Date();
    await sendLoginMail('u1', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/130');
    expect(sendMail.mock.calls[0][0].subject).toBe('Welcome to Overlay');
  });

  it('sends a sign-in alert to an existing account, once a minute at most', async () => {
    user.createdAt = new Date(Date.now() - 86400_000);
    await sendLoginMail('u1', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/130');
    await sendLoginMail('u1', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/130');
    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(sendMail.mock.calls[0][0].subject).toBe('You signed in to Overlay');
    expect(sendMail.mock.calls[0][0].to).toBe('ada@example.com');
  });
});
