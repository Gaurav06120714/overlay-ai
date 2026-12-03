import { createMailTransport } from '../lib/mailTransport';
import { env } from '../config/env';
import logger from '../lib/logger';
import { render } from '../lib/mailLayout';

/**
 * Magic-link email delivery.
 *
 * SMTP transport is built only when SMTP_HOST is configured; otherwise the
 * login link is printed to the console so local dev never needs credentials.
 * All settings come from the zod-validated env module — no direct process.env
 * reads outside it.
 */
export class MailerService {
  private static transporter = createMailTransport();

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
    const subject = 'Your Overlay sign-in link';
    // Same card layout as the other mails (lib/mailLayout).
    const { html, text } = render({
      subject,
      title: 'Sign in to Overlay',
      preview: 'Your sign-in link. It works once, for 15 minutes.',
      paragraphs: ['Press the button to sign in to your Overlay account. The link works once and expires in 15 minutes.'],
      button: { label: 'Sign in to Overlay', href: loginUrl },
      closing: [
        `<span style="font-size:13px;color:#6B7180">Button not working? Paste this link into your browser:<br><a href="${loginUrl.replace(/&/g, '&amp;')}" style="color:#2B45D4;word-break:break-all">${loginUrl.replace(/&/g, '&amp;')}</a></span>`,
        'If you didn’t ask for this, you can ignore this mail. Nobody can sign in without the link, and your account is safe.',
      ],
    }, '');

    try {
      await this.transporter.sendMail({ from, to: toEmail, subject, text, html });
      logger.info({ to: toEmail }, 'Magic link email sent via SMTP');
    } catch (error) {
      logger.error(error, 'Failed to send magic link email via SMTP');
      throw new Error('Failed to send login email. Please try again.');
    }
  }
}
