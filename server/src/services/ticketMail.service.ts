// Support ticket mails: "we got it" when a ticket is opened, the reply when staff answer, and a notice when it's
// resolved. Each carries the ticket number in the subject, as "[Ticket #12]", so mail apps thread them. Internal
// notes never mail anyone. Never throws, never blocks the request; does nothing when mail isn't configured.
import { env } from '../config/env';
import { createMailTransport } from '../lib/mailTransport';
import { adminPrisma } from '../lib/prisma';
import { render, esc, SITE, type Mail } from '../lib/mailLayout';
import logger from '../lib/logger';

const transport = createMailTransport();

export type TicketMailKind = 'received' | 'reply' | 'resolved';
type T = { number: number; subject: string; status: string; hasAccount: boolean };

const STATUS: Record<string, string> = { open: 'Open, waiting on our team', pending: 'Waiting on your reply', resolved: 'Resolved', closed: 'Closed' };
const QUOTE = 'display:block;margin:0;padding:12px 16px;border-left:3px solid #2B45D4;background:#F4F6FE;border-radius:0 10px 10px 0;font-size:15px;line-height:24px;color:#1F2430';
const when = () => new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }) + ' IST';

/** The mail for one ticket event. `reply` is the staff message (plain text, escaped here). */
export function ticketMail(kind: TicketMailKind, t: T, reply = ''): Mail {
  const tag = `[Ticket #${t.number}]`;
  const details: [string, string][] = [['Ticket', `#${t.number}`], ['Subject', t.subject], ['Status', STATUS[t.status] ?? t.status]];
  // Signed-in customers follow up on the Help page; guests (email only) can't open it, so they reply to the mail.
  const button = t.hasAccount ? { label: 'View your ticket', href: `${SITE}/help#support` } : undefined;
  const follow = t.hasAccount
    ? 'To add more detail, open the ticket on the Help page and reply there, so everything stays in one place.'
    : `To add more detail, reply to this mail and keep <b>${esc(tag)}</b> in the subject.`;
  if (kind === 'received') {
    return {
      subject: `${tag} We received your request: ${t.subject}`, title: 'We received your request',
      preview: `Your ticket number is #${t.number}. We usually reply within a day.`,
      paragraphs: [`Thanks for contacting Overlay support. Your request has been logged as <b>ticket #${t.number}</b>, and a member of our team will reply, usually within one working day.`],
      details: [...details, ['Opened', when()]], closing: [follow], button,
    };
  }
  if (kind === 'reply') {
    const body = esc(reply.trim()).replace(/\r?\n/g, '<br>');
    const done = ['resolved', 'closed'].includes(t.status);
    return {
      subject: `Re: ${tag} ${t.subject}`, title: `New reply on ticket #${t.number}`,
      preview: reply.trim().slice(0, 120),
      paragraphs: [`Our support team replied to your ticket <b>#${t.number}</b>:`, `<span style="${QUOTE}">${body}</span>`],
      details, button,
      closing: [done ? 'We’ve marked this ticket as resolved. If anything still isn’t working, reply and we’ll reopen it.' : follow],
    };
  }
  return {
    subject: `${tag} Resolved: ${t.subject}`, title: `Ticket #${t.number} is resolved`,
    preview: 'We’ve marked your request as resolved.',
    paragraphs: [`We’ve marked your ticket <b>#${t.number}</b> as resolved. We hope that sorted it out.`],
    details: [...details, ['Resolved', when()]], button,
    closing: [t.hasAccount ? 'If the problem is still there, reply on the ticket within a few days and it reopens automatically.' : `If the problem is still there, reply to this mail and keep <b>${esc(tag)}</b> in the subject.`],
  };
}

/** Mails the customer about their ticket. Never throws; false when nothing was sent. */
export async function sendTicketMail(kind: TicketMailKind, ticketId: string, reply = ''): Promise<boolean> {
  try {
    if (!transport || !env.SMTP_PASS) return false;
    const t = await adminPrisma.supportTicket.findUnique({ where: { id: ticketId }, select: { number: true, subject: true, status: true, email: true, userId: true } });
    if (!t) return false;
    const u = t.userId ? await adminPrisma.user.findUnique({ where: { id: t.userId }, select: { email: true, displayName: true } }) : null;
    const to = u?.email || t.email;
    if (!to || /@overlay\.local$/.test(to)) return false;
    const m = ticketMail(kind, { number: t.number, subject: t.subject, status: t.status, hasAccount: !!t.userId }, reply);
    const { html, text } = render(m, u?.displayName || '');
    await transport.sendMail({
      from: env.MAIL_FROM || 'Overlay <hello@overlayai.dev>', replyTo: env.MAIL_REPLY_TO || 'hello@overlayai.dev',
      to, subject: m.subject, html, text,
    });
    logger.info({ kind, ticket: t.number }, 'ticket mail sent');
    return true;
  } catch (err) {
    logger.warn({ err, kind, ticketId }, 'ticket mail failed');
    return false;
  }
}
