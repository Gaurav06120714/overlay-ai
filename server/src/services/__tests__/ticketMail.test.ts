import { describe, it, expect, vi, beforeEach } from 'vitest';
import { sendTicketMail, ticketMail } from '../ticketMail.service';

const h = vi.hoisted(() => ({
  sendMail: vi.fn().mockResolvedValue({}),
  ticket: { number: 12, subject: 'I cant add my coding profiles', status: 'pending', email: null as string | null, userId: 'u1' as string | null },
  user: { email: 'ada@example.com', displayName: 'Ada Lovelace' } as { email: string; displayName: string } | null,
}));
vi.mock('../../lib/mailTransport', () => ({ createMailTransport: () => ({ sendMail: h.sendMail }) }));
vi.mock('../../config/env', async (orig) => ({ ...(await orig<object>()), env: { ...(await orig<{ env: object }>()).env, SMTP_PASS: 're_x' } }));
vi.mock('../../lib/prisma', () => ({ adminPrisma: { supportTicket: { findUnique: vi.fn(async () => h.ticket) }, user: { findUnique: vi.fn(async () => h.user) } } }));

const last = () => h.sendMail.mock.calls.at(-1)![0] as { to: string; subject: string; html: string; text: string };

describe('ticket mails', () => {
  beforeEach(() => {
    h.sendMail.mockClear();
    h.ticket = { number: 12, subject: 'I cant add my coding profiles', status: 'pending', email: null, userId: 'u1' };
    h.user = { email: 'ada@example.com', displayName: 'Ada Lovelace' };
  });

  it('confirms a new ticket with its number, to the account email', async () => {
    h.ticket.status = 'open';
    expect(await sendTicketMail('received', 't1')).toBe(true);
    const m = last();
    expect([m.to, m.subject]).toEqual(['ada@example.com', '[Ticket #12] We received your request: I cant add my coding profiles']);
    expect(m.text).toContain('Hi Ada,');
    expect(m.text).toContain('Ticket: #12');
    expect(m.text).toContain('Status: Open, waiting on our team');
    expect(m.text).toContain('View your ticket: https://overlayai.dev/help#support');
  });

  it('sends the staff reply, escaped, threaded under the ticket number', async () => {
    await sendTicketMail('reply', 't1', 'Try reconnecting <b>LeetCode</b>.\nThen sync again.');
    const m = last();
    expect(m.subject).toBe('Re: [Ticket #12] I cant add my coding profiles');
    expect(m.html).toContain('Try reconnecting &lt;b&gt;LeetCode&lt;/b&gt;.<br>Then sync again.');
    expect(m.html).not.toContain('<b>LeetCode</b>');
    expect(m.text).toContain('Status: Waiting on your reply');
  });

  it('tells the customer when it is resolved', async () => {
    h.ticket.status = 'resolved';
    await sendTicketMail('resolved', 't1');
    expect(last().subject).toBe('[Ticket #12] Resolved: I cant add my coding profiles');
    expect(last().text).toContain('Status: Resolved');
  });

  it('mails guests at the address they gave, and asks them to reply by mail (no Help page link)', async () => {
    h.ticket.userId = null; h.ticket.email = 'guest@example.com'; h.user = null;
    await sendTicketMail('reply', 't1', 'Thanks for the details.');
    const m = last();
    expect(m.to).toBe('guest@example.com');
    expect(m.text).not.toContain('help#support');
    expect(m.text).toContain('keep [Ticket #12] in the subject');
  });

  it('sends nothing without an address, and never throws', async () => {
    h.ticket.userId = null; h.ticket.email = null; h.user = null;
    expect(await sendTicketMail('received', 't1')).toBe(false);
    h.sendMail.mockRejectedValueOnce(new Error('down'));
    h.ticket.email = 'guest@example.com';
    expect(await sendTicketMail('received', 't1')).toBe(false);
  });

  it('a reply that also resolves the ticket says so', () => {
    const m = ticketMail('reply', { number: 3, subject: 's', status: 'resolved', hasAccount: true }, 'Fixed.');
    expect(m.closing?.[0]).toContain('marked this ticket as resolved');
  });
});
