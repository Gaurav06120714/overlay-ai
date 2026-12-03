import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const sendMail = vi.fn();

vi.mock('nodemailer', () => {
  // Fresh vi.fn() per (re)load — the transporter is built once at module load,
  // so assertions inspect the createTransport of THAT import.
  const createTransport = vi.fn(() => ({ sendMail }));
  return { createTransport, default: { createTransport } };
});

/** Fresh MailerService + nodemailer mock under the given env overrides. */
async function buildMailer(overrides: Record<string, string | undefined> = {}) {
  vi.resetModules();
  Object.assign(process.env, overrides);
  const { MailerService } = await import('../mailer.service');
  const { createTransport } = (await import('nodemailer')) as any;
  return { MailerService, createTransport };
}

const BASE_ENV = { ...process.env };

describe('MailerService.sendMagicLinkEmail', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.SMTP_HOST;
    delete process.env.SMTP_PORT;
    delete process.env.SMTP_SECURE;
    delete process.env.SMTP_USER;
    delete process.env.SMTP_PASS;
    delete process.env.SMTP_FROM;
    delete process.env.MAIL_FROM;
  });

  afterEach(() => {
    process.env = { ...BASE_ENV };
  });

  it('sends branded text + HTML via SMTP when SMTP_HOST is configured', async () => {
    const { MailerService, createTransport } = await buildMailer({
      SMTP_HOST: 'smtp.overlay.test',
      SMTP_PORT: '587',
      SMTP_USER: 'cv-mailer',
      SMTP_PASS: 'secret',
      MAIL_FROM: '"Overlay" <no-reply@overlay.dev>',
    });
    void MailerService;

    expect(createTransport).toHaveBeenCalledTimes(1);
    expect(createTransport).toHaveBeenCalledWith(
      expect.objectContaining({
        host: 'smtp.overlay.test',
        port: 587,
        secure: false,
        auth: { user: 'cv-mailer', pass: 'secret' },
      }),
    );

    await MailerService.sendMagicLinkEmail('user@example.com', 'http://localhost:3000/login/callback/email?token=abc');

    expect(sendMail).toHaveBeenCalledTimes(1);
    const mail = sendMail.mock.calls[0][0] as Record<string, string>;
    expect(mail.from).toContain('no-reply@overlay.dev');
    expect(mail.to).toBe('user@example.com');
    expect(mail.subject).toBe('Your Overlay sign-in link');
    expect(mail.html).toContain('#2B45D4');
    expect(mail.html).toContain('href="http://localhost:3000/login/callback/email?token=abc"');
    expect(mail.text).toContain('http://localhost:3000/login/callback/email?token=abc');
  });

  it('uses implicit TLS on port 465 unless SMTP_SECURE overrides it', async () => {
    const first = await buildMailer({ SMTP_HOST: 'smtp.overlay.test', SMTP_PORT: '465' });
    void first.MailerService;
    expect(first.createTransport).toHaveBeenCalledWith(expect.objectContaining({ secure: true }));

    const second = await buildMailer({ SMTP_HOST: 'smtp.overlay.test', SMTP_PORT: '465', SMTP_SECURE: 'false' });
    void second.MailerService;
    expect(second.createTransport).toHaveBeenCalledWith(expect.objectContaining({ secure: false }));
  });

  it('falls back to console-printing the link when SMTP_HOST is unset', async () => {
    const { MailerService, createTransport } = await buildMailer();

    await expect(MailerService.sendMagicLinkEmail('user@example.com', 'http://localhost:3000/x?token=t')).resolves.toBeUndefined();
    expect(createTransport).not.toHaveBeenCalled();
    expect(sendMail).not.toHaveBeenCalled();
  });

  it('throws a user-safe error when the transport fails', async () => {
    sendMail.mockRejectedValueOnce(new Error('smtp down'));
    const { MailerService } = await buildMailer({ SMTP_HOST: 'smtp.overlay.test' });

    await expect(MailerService.sendMagicLinkEmail('user@example.com', 'http://x/y')).rejects.toThrow(
      'Failed to send login email. Please try again.',
    );
  });
});
