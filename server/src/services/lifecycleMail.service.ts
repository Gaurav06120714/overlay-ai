// Lifecycle mails from hello@overlayai.dev: welcome on sign-up, thanks when someone downloads the Mac app or
// connects it, and a review request a few days after sign-up. Each is sent at most once per person (Redis
// keys), never blocks the request that triggered it, and does nothing when mail isn't configured.
import nodemailer from 'nodemailer';
import { env } from '../config/env';
import logger from '../lib/logger';
import { redis } from '../lib/redis';
import { adminPrisma } from '../lib/prisma';

const SITE = 'https://overlayai.dev';
const DMG = 'https://github.com/Gaurav06120714/overlay-ai/releases/latest/download/Overlay.dmg';

const transport = env.SMTP_HOST
  ? nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT ? Number(env.SMTP_PORT) : 587,
      secure: env.SMTP_SECURE ? env.SMTP_SECURE === 'true' : env.SMTP_PORT === '465',
      ...(env.SMTP_USER && env.SMTP_PASS ? { auth: { user: env.SMTP_USER, pass: env.SMTP_PASS } } : {}),
    })
  : null;

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export interface Mail { subject: string; heading: string; paragraphs: string[]; button?: { label: string; href: string }; footnote?: string }

/** The Overlay mail layout: light, one cobalt button, inline styles only (mail clients drop <style>). */
export function render(m: Mail, name: string): { html: string; text: string } {
  const hi = name ? `Hi ${esc(name.split(' ')[0])},` : 'Hi,';
  const html = `<!doctype html><html><body style="margin:0;background:#F5F6F8;font-family:-apple-system,'Helvetica Neue',Arial,sans-serif;color:#12151C">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F5F6F8;padding:32px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border:1px solid #E0E3E9;border-radius:14px">
<tr><td style="padding:28px 30px 8px"><table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td style="width:30px;height:30px;background:#12151C;border-radius:8px;text-align:center;color:#F5F6F8;font-weight:800;font-size:15px">◐</td>
<td style="padding-left:10px;font-weight:700;font-size:17px">Overlay</td></tr></table></td></tr>
<tr><td style="padding:12px 30px 0"><h1 style="margin:0 0 14px;font-size:22px;line-height:1.25">${esc(m.heading)}</h1>
<p style="margin:0 0 12px;font-size:15px;line-height:1.55;color:#353B49">${hi}</p>
${m.paragraphs.map((p) => `<p style="margin:0 0 12px;font-size:15px;line-height:1.55;color:#353B49">${p}</p>`).join('')}
${m.button ? `<p style="margin:20px 0 8px"><a href="${m.button.href}" style="display:inline-block;background:#2B45D4;color:#ffffff;text-decoration:none;font-weight:600;font-size:15px;padding:12px 20px;border-radius:10px">${esc(m.button.label)}</a></p>` : ''}
</td></tr>
<tr><td style="padding:18px 30px 26px;font-size:12.5px;line-height:1.5;color:#5B6170">${m.footnote ? `${m.footnote}<br>` : ''}Reply to this mail to reach a real person. · <a href="${SITE}" style="color:#5B6170">overlayai.dev</a></td></tr>
</table></td></tr></table></body></html>`;
  const strip = (s: string) => s.replace(/<a [^>]*href="([^"]+)"[^>]*>([^<]+)<\/a>/g, '$2 ($1)').replace(/<[^>]+>/g, '');
  const text = [hi, '', ...m.paragraphs.map(strip), '', m.button ? `${m.button.label}: ${m.button.href}` : '', '', 'Reply to this mail to reach a real person.'].join('\n');
  return { html, text };
}

export const MAILS = {
  welcome: (): Mail => ({
    subject: 'Welcome to Overlay',
    heading: 'Welcome to Overlay',
    paragraphs: [
      'Your account works across all of overlayai.dev: the coding hub, practice interviews and your public profile.',
      'Three things to try first: <b>connect LeetCode, Codeforces, CodeChef or HackerRank</b> to see all your stats in one place, run a <a href="' + SITE + '/app" style="color:#2B45D4">mock interview</a> built from your resume, and get the free <a href="' + SITE + '/download" style="color:#2B45D4">Mac app</a>, which answers interview questions on your screen while staying out of screen share.',
    ],
    button: { label: 'Open your dashboard', href: `${SITE}/dashboard` },
  }),
  download: (): Mail => ({
    subject: 'Thanks for downloading Overlay',
    heading: 'Your download is on its way',
    paragraphs: [
      'Open <b>Overlay.dmg</b> and drag Overlay into Applications. The first time, macOS may ask you to allow it in System Settings → Privacy &amp; Security, because Overlay isn’t notarized yet.',
      'Then follow the five-minute setup: choose your AI (Ollama is free and works offline), add your resume, and sign in under <b>General → Account</b> so your solved problems shape your coding answers.',
    ],
    button: { label: 'See the setup steps', href: `${SITE}/download` },
    footnote: `If the download didn’t start: <a href="${DMG}" style="color:#5B6170">download Overlay.dmg</a>.`,
  }),
  appConnected: (): Mail => ({
    subject: 'Overlay for Mac is connected',
    heading: 'Overlay for Mac is connected',
    paragraphs: [
      'Your Mac app is now signed in. When an interviewer asks a problem you’ve solved before, the answer follows your own solution and language, and practice rounds focus on your weakest topics.',
      'Tip: press <b>⌃Space</b> to show or hide the popup, and <b>⌃↵</b> to answer the last question.',
      'If this wasn’t you, sign it out in Settings → Signed-in apps and devices.',
    ],
    button: { label: 'Manage your devices', href: `${SITE}/settings#extsessions` },
  }),
  review: (): Mail => ({
    subject: 'How is Overlay working for you?',
    heading: 'Would you tell us how it went?',
    paragraphs: [
      'You’ve had Overlay for a few days. Whether it helped in an interview or got in the way, an honest review helps other people decide and helps us fix what’s wrong.',
      'Just reply to this mail with a line or two, or leave a review on GitHub. A star on the repository helps too.',
    ],
    button: { label: 'Leave a review', href: 'https://github.com/Gaurav06120714/overlay-ai/discussions' },
  }),
};

/** Sends one lifecycle mail at most once per person. Never throws. */
export async function sendOnce(kind: keyof typeof MAILS, userId: string): Promise<boolean> {
  // "mail2:" — every "mail:" mark was left by a send that failed before SMTP_PASS existed, so start fresh.
  const key = `mail2:${kind}:${userId}`;
  let claimed = false;
  try {
    if (!transport || !env.SMTP_PASS) return false;
    const u = await adminPrisma.user.findUnique({ where: { id: userId }, select: { email: true, displayName: true, handle: true } });
    if (!u?.email || /@overlay\.local$/.test(u.email)) return false;
    if (!(await redis.set(key, '1', 'NX'))) return false; // already sent
    claimed = true;
    const m = MAILS[kind]();
    const { html, text } = render(m, u.displayName || '');
    await transport.sendMail({
      from: env.MAIL_FROM || 'Overlay <hello@overlayai.dev>',
      replyTo: env.MAIL_REPLY_TO || 'hello@overlayai.dev',
      to: u.email, subject: m.subject, html, text,
    });
    logger.info({ kind, userId }, 'lifecycle mail sent');
    return true;
  } catch (err) {
    logger.warn({ err, kind, userId }, 'lifecycle mail failed');
    if (claimed) await redis.del(key).catch(() => {}); // not sent, so let a later attempt try again
    return false;
  }
}

/** Daily: review requests to people who signed up 3–4 days ago. */
export async function sendReviewRequests(): Promise<number> {
  const now = Date.now();
  const due = await adminPrisma.user.findMany({
    where: { createdAt: { gte: new Date(now - 4 * 86400_000), lt: new Date(now - 3 * 86400_000) }, email: { not: null } },
    select: { id: true }, take: 500,
  });
  let sent = 0;
  for (const u of due) if (await sendOnce('review', u.id)) sent++;
  return sent;
}
