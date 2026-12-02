import nodemailer from 'nodemailer';
import { env } from '../config/env';
import logger from '../lib/logger';

/**
 * Magic-link email delivery.
 *
 * SMTP transport is built only when SMTP_HOST is configured; otherwise the
 * login link is printed to the console so local dev never needs credentials.
 * All settings come from the zod-validated env module — no direct process.env
 * reads outside it.
 */
export class MailerService {
  private static transporter = env.SMTP_HOST
    ? nodemailer.createTransport({
        host: env.SMTP_HOST,
        port: env.SMTP_PORT ? Number(env.SMTP_PORT) : 587,
        secure: env.SMTP_SECURE ? env.SMTP_SECURE === 'true' : env.SMTP_PORT === '465',
        ...(env.SMTP_USER && env.SMTP_PASS ? { auth: { user: env.SMTP_USER, pass: env.SMTP_PASS } } : {}),
      })
    : null;

  static async sendMagicLinkEmail(toEmail: string, loginUrl: string): Promise<void> {
    if (!this.transporter) {
      // Dev fallback: no SMTP_HOST configured → print the link instead of sending.
      logger.warn('SMTP_HOST not configured — printing magic link to console (dev fallback)');
      logger.info(
        `\n=========================================\n` +
          `PASSWORDLESS EMAIL MAGIC LINK\n` +
          `Recipient: ${toEmail}\n` +
          `Login URL: ${loginUrl}\n` +
          `=========================================`,
      );
      return;
    }

    const from = env.MAIL_FROM || env.SMTP_FROM || '"Overlay" <noreply@overlayai.dev>';
    const subject = 'Sign in to Overlay';
    // Inline styles only, no external images, Overlay cobalt accent (#2B45D4).
    const html = `
<!doctype html>
<html>
  <body style="margin:0;padding:0;background:#F5F6F8;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F5F6F8;padding:32px 12px;">
      <tr><td align="center">
        <table role="presentation" width="500" cellpadding="0" cellspacing="0"
               style="max-width:500px;width:100%;background:#ffffff;border:1px solid #E0E3E9;border-radius:12px;overflow:hidden;">
          <tr><td style="background:#2B45D4;padding:18px 28px;">
            <span style="color:#ffffff;font-size:18px;font-weight:700;letter-spacing:.5px;">Overlay</span>
          </td></tr>
          <tr><td style="padding:28px;">
            <h2 style="margin:0 0 12px;color:#2b2a26;font-size:20px;">Your sign-in link</h2>
            <p style="margin:0 0 20px;color:#4a483f;font-size:15px;line-height:1.6;">
              Click the button below to sign in securely to your Overlay account.
              This link expires in 15 minutes and can be used only once.
            </p>
            <table role="presentation" cellpadding="0" cellspacing="0" align="center" style="margin:24px 0;">
              <tr><td align="center" bgcolor="#2B45D4" style="border-radius:8px;">
                <a href="${loginUrl}" target="_blank"
                   style="display:inline-block;padding:13px 30px;background-color:#2B45D4;color:#ffffff;
                          font-weight:700;font-size:15px;text-decoration:none;border-radius:8px;">Sign in to Overlay</a>
              </td></tr>
            </table>
            <p style="margin:0;color:#6f6d61;font-size:13px;line-height:1.6;">
              If you didn't request this email, you can safely ignore it — your account is safe.
            </p>
            <hr style="border:0;border-top:1px solid #e0dcd0;margin:22px 0;" />
            <p style="margin:0;color:#9c9a8e;font-size:11px;line-height:1.6;word-break:break-all;">
              Button not working? Copy and paste this link into your browser:<br/>${loginUrl}
            </p>
          </td></tr>
        </table>
      </td></tr>
    </table>
  </body>
</html>`;
    const text = [
      'Overlay sign-in link',
      '',
      'Click the link below to sign in securely to your Overlay account.',
      'It expires in 15 minutes and can be used only once:',
      loginUrl,
      '',
      "If you didn't request this email, you can safely ignore it.",
    ].join('\n');

    try {
      await this.transporter.sendMail({ from, to: toEmail, subject, text, html });
      logger.info({ to: toEmail }, 'Magic link email sent via SMTP');
    } catch (error) {
      logger.error(error, 'Failed to send magic link email via SMTP');
      throw new Error('Failed to send login email. Please try again.');
    }
  }
}
