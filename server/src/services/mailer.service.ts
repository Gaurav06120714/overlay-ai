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
    // Same written-letter layout as the other mails (lifecycleMail.service): no banner or button image.
    const { html, text } = render({
      subject,
      preview: 'Your sign-in link. It works once, for 15 minutes.',
      paragraphs: [
        'Here’s the link to sign in to your Overlay account. It works once and expires in 15 minutes.',
        `<a href="${loginUrl}" style="color:#2B45D4;word-break:break-all">${loginUrl.replace(/&/g, '&amp;')}</a>`,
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
