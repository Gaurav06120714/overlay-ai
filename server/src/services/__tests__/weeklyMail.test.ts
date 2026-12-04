import { describe, it, expect, vi, beforeEach } from 'vitest';
import { sendWeeklySummaries, weeklyMail, render } from '../lifecycleMail.service';

const NOW = Date.parse('2026-12-06T15:00:00Z'); // a Sunday
const daysAgo = (d: number) => new Date(NOW - d * 86400_000);
const h = vi.hoisted(() => ({
  sendMail: vi.fn().mockResolvedValue({}),
  users: {} as Record<string, { email: string; displayName: string; settings: object }>,
  rows: [] as object[],
  keys: new Map<string, string>(),
}));
vi.mock('../../lib/mailTransport', () => ({ createMailTransport: () => ({ sendMail: h.sendMail }) }));
vi.mock('../../config/env', async (orig) => ({ ...(await orig<object>()), env: { ...(await orig<{ env: object }>()).env, SMTP_PASS: 're_x' } }));
vi.mock('../../lib/prisma', () => ({
  adminPrisma: {
    user: { findUnique: vi.fn(async ({ where }: { where: { id: string } }) => h.users[where.id]) },
    interviewSession: { findMany: vi.fn(async () => h.rows) },
  },
}));
vi.mock('../../lib/redis', () => {
  const multi = () => { const m = { incr: (k: string) => (h.keys.set(k, String(Number(h.keys.get(k) || 0) + 1)), m), expire: () => m, exec: async () => [] }; return m; };
  return { redis: {
    set: vi.fn(async (k: string) => (h.keys.has(k) ? null : (h.keys.set(k, '1'), 'OK'))),
    get: vi.fn(async (k: string) => h.keys.get(k) ?? null),
    del: vi.fn(), multi,
  } };
});

const run = (userId: string, ago: number, avgScore: number | null, rounds: { question: string; score: number | null }[], kind = 'practice') =>
  ({ userId, kind, startedAt: daysAgo(ago), questions: rounds.length, avgScore, rounds });

describe('weekly progress mail', () => {
  beforeEach(() => {
    h.sendMail.mockClear(); h.keys.clear();
    h.users = {
      a: { email: 'a@example.com', displayName: 'Ada Lovelace', settings: {} },
      b: { email: 'b@example.com', displayName: 'Bob', settings: { notifications: { weeklySummary: false } } },
      c: { email: 'c@example.com', displayName: 'Cy', settings: {} },
    };
    h.rows = [
      run('a', 1, 7, [{ question: 'Why <this> company?', score: 4 }, { question: 'Tell me about yourself', score: 10 }]),
      run('a', 3, 5, [{ question: 'Why <this> company?', score: 3 }]),
      run('a', 10, 5, [{ question: 'Biggest weakness', score: 5 }]),
      run('b', 2, 6, [{ question: 'Q', score: 6 }]),
      run('c', 9, 6, [{ question: 'Old only', score: 2 }]), // nothing this week
    ];
  });

  it('compares the week with the one before and links the weakest question', () => {
    const m = weeklyMail(h.rows.filter((r) => (r as { userId: string }).userId === 'a') as never, NOW)!;
    expect(m.subject).toBe('Your week in Overlay: 3 questions practised');
    expect(m.details).toContainEqual(['Average', '6/10 (up 1 from last week)']);
    const { html, text } = render(m, 'Ada');
    expect(html).toContain('Why &lt;this&gt; company?</b> (4/10)'); // latest score, escaped
    expect(html).toContain('/app?q=Why%20%3Cthis%3E%20company%3F#interview');
    expect(text).toContain('See your progress');
    expect(weeklyMail([run('c', 9, 6, [])] as never, NOW)).toBeNull();
  });

  it('reminds about an open week plan, even in a week with no practice', () => {
    const roadmap = [
      { day: 1, focus: 'Done day', tasks: ['x'], done: [true] },
      { day: 2, focus: 'Tell <stories>', tasks: ['y', 'z'], done: [true, false] },
    ];
    const mock = { ...run('c', 9, null, [], 'interview'), review: { score: 60, verdict: 'no_hire', roadmap } };
    const m = weeklyMail([mock] as never, NOW)!;
    expect(m.details).toContainEqual(['Your plan', '2 of 3 tasks done']);
    expect(render(m, 'Cy').html).toContain('day 2: <b>Tell &lt;stories&gt;</b>');
    const finished = { ...mock, review: { ...mock.review, roadmap: [roadmap[0]] } };
    expect(weeklyMail([finished] as never, NOW)).toBeNull();
  });

  it('sends once a week, only to people who practised and want it', async () => {
    expect(await sendWeeklySummaries(NOW)).toBe(1);
    expect(h.sendMail).toHaveBeenCalledTimes(1);
    expect(h.sendMail.mock.calls[0][0].to).toBe('a@example.com');
    expect(await sendWeeklySummaries(NOW)).toBe(0);
  });

  it('shares the daily budget with the release mails', async () => {
    h.keys.set('mail3:release:day:2026-12-06', '80');
    expect(await sendWeeklySummaries(NOW)).toBe(0);
  });
});
