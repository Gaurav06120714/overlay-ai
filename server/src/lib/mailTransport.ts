// One mail sender for the whole server. Render's free plan blocks outgoing SMTP (ports 25/465/587), so when
// the configured host is Resend we send over its HTTPS API with the same key (SMTP_PASS); any other host
// still goes through nodemailer.
import nodemailer from 'nodemailer';
import { env } from '../config/env';

export interface OutgoingMail { from: string; to: string; subject: string; text: string; html: string; replyTo?: string }
export interface MailTransport { sendMail(m: OutgoingMail): Promise<unknown> }

export function resendTransport(key: string, fetchFn: typeof fetch = fetch): MailTransport {
  return {
    async sendMail(m) {
      const res = await fetchFn('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: m.from, to: [m.to], subject: m.subject, text: m.text, html: m.html, ...(m.replyTo ? { reply_to: m.replyTo } : {}) }),
        signal: AbortSignal.timeout(15000),
      });
      if (!res.ok) throw new Error(`Resend API ${res.status}: ${(await res.text()).slice(0, 200)}`);
      return res.json();
    },
  };
}

export function createMailTransport(): MailTransport | null {
  if (!env.SMTP_HOST) return null;
  if (/(^|\.)resend\.com$/i.test(env.SMTP_HOST) && env.SMTP_PASS) return resendTransport(env.SMTP_PASS);
  return nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT ? Number(env.SMTP_PORT) : 587,
    secure: env.SMTP_SECURE ? env.SMTP_SECURE === 'true' : env.SMTP_PORT === '465',
    ...(env.SMTP_USER && env.SMTP_PASS ? { auth: { user: env.SMTP_USER, pass: env.SMTP_PASS } } : {}),
  });
}
