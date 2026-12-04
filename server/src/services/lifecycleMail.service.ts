// Lifecycle mails from hello@overlayai.dev: welcome on sign-up, thanks when someone downloads the Mac app or
// connects it, and a review request a few days after sign-up. Each is sent at most once per person (Redis
// keys), never blocks the request that triggered it, and does nothing when mail isn't configured.
import { env } from '../config/env';
import { createMailTransport } from '../lib/mailTransport';
import { device } from '../routes/admin.routes';
import logger from '../lib/logger';
import { redis } from '../lib/redis';
import { adminPrisma } from '../lib/prisma';
import { render, esc, SITE, LINK as A, type Mail } from '../lib/mailLayout';

export { render, type Mail };
const DMG = 'https://github.com/Gaurav06120714/overlay-ai/releases/latest/download/Overlay.dmg';

const transport = createMailTransport();

/**
 * The latest release. Bump `id` (and the items) with every app release or new web feature: after the next deploy
 * every user gets one "new in Overlay" mail for it (sendReleaseMails), and the other mails' "What's new" box
 * shows the same items. Keep it to the 3–4 things people notice.
 */
export const RELEASE = {
  id: '2.0.0', // also carries 1.9.0, whose mail never went out
  // Not before this day (UTC), so a release that follows the last one closely doesn't mean two mails in a day.
  sendFrom: '2026-12-06',
  // When this release went live: people who signed up after it already had these items in their welcome mail.
  releasedAt: '2026-12-04T17:30:00Z',
  subject: 'New in Overlay: a mock interview panel that talks, then reviews you',
  items: [
    '<b>Mock interviews that talk back.</b> Paste the job description and AI interviewers ask you questions out loud, full screen, from the role and your resume. Pick a panel: Maya from HR and Daniel, an engineer, take turns.',
    '<b>An honest review when it ends:</b> a score out of 100, hire or no hire, and for every answer what you did well, what was missing and a stronger answer built only from your resume.',
    '<b>How you spoke:</b> pace, filler words and very short answers, plus a one-click retake of your weakest questions.',
    `<b>A plan for your week:</b> 7 days of tasks to tick off, on your <a href="${SITE}/interviews" style="${A}">Interviews page</a> too, with a Sunday reminder of what’s next.`,
  ],
};
export const WHATS_NEW = { title: 'What’s new in Overlay', items: RELEASE.items };

/** "So far you've synced 312 solved problems (LeetCode 200, Codeforces 112)." Empty when nothing is synced. */
export async function progressLine(userId: string): Promise<string> {
  try {
    const snaps = await adminPrisma.statsSnapshot.findMany({ where: { userId }, select: { platform: true, payload: true } });
    const per = snaps
      .map((s) => [s.platform, Number((s.payload as { total?: unknown } | null)?.total) || 0] as const)
      .filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
    const total = per.reduce((t, [, n]) => t + n, 0);
    if (!total) return '';
    const name = (p: string) => ({ leetcode: 'LeetCode', codeforces: 'Codeforces', codechef: 'CodeChef', hackerrank: 'HackerRank' })[p.toLowerCase()] ?? p;
    return `Your progress so far: <b>${total.toLocaleString('en-IN')} solved problems</b> synced (${per.map(([p, n]) => `${name(p)} ${n.toLocaleString('en-IN')}`).join(', ')}). The <a href="${SITE}/analytics" style="${A}">Analytics page</a> shows where to go next.`;
  } catch { return ''; }
}

export const MAILS = {
  welcome: (): Mail => ({
    subject: 'Welcome to Overlay',
    preview: 'Your account is ready. Here’s how to get the most out of it.',
    paragraphs: [
      'Thanks for signing up. Your Overlay account works across all of overlayai.dev: the coding hub, practice interviews and your public profile.',
      'Three things worth doing first:',
      `1. <b>Connect your coding profiles</b> (LeetCode, Codeforces, CodeChef or HackerRank) on the <a href="${SITE}/connect" style="${A}">Connect page</a>, so all your stats show in one place.<br>2. <b>Run a mock interview</b> <a href="${SITE}/app" style="${A}">in your browser</a>, built from your resume.<br>3. <b>Get the free <a href="${SITE}/download" style="${A}">Mac app</a></b> for full-screen mock interviews with an AI interviewer who talks to you.`,
    ],
    list: WHATS_NEW,
    button: { label: 'Open your dashboard', href: `${SITE}/dashboard` },
  }),
  download: (): Mail => ({
    subject: 'Setting up Overlay for Mac',
    preview: 'Install it, sign in, and you’re ready in about five minutes.',
    paragraphs: [
      'Thanks for downloading Overlay for Mac. Here’s how to get it running:',
      `1. Open <b>Overlay.dmg</b> and drag Overlay into Applications. The first time, macOS may ask you to allow it in System Settings → Privacy &amp; Security, because Overlay isn’t notarized yet.<br>2. Click <b>Sign in with Google</b> at the bottom of the sidebar.<br>3. Under <b>AI models</b>, choose <b>Overlay cloud</b>: free, with nothing to install. (Prefer everything to stay on your Mac? Choose Ollama instead.)<br>4. Under <b>Interview</b>, paste the job description and add your resume, then press <b>Start mock interview</b>.`,
      'The <b>Ready?</b> list on the Interview page shows anything still missing, with a button to fix it.',
    ],
    button: { label: 'See the full setup guide', href: `${SITE}/download` },
    footnote: `If the download didn’t start: <a href="${DMG}" style="color:#6B7180">download Overlay.dmg</a>.`,
  }),
  appConnected: (): Mail => ({
    subject: 'Overlay for Mac is now signed in',
    preview: 'Your Mac app is connected to your account.',
    paragraphs: [
      'Your Mac app is now signed in to your Overlay account. That turns on <b>Overlay cloud</b>, the free AI that needs no setup, and syncs your mock interviews and practice scores to overlayai.dev.',
      'Next: paste a job description on the <b>Interview</b> page and press <b>Start mock interview</b>.',
      `If this wasn’t you, sign the device out under <a href="${SITE}/settings#extsessions" style="${A}">Settings → Signed-in apps and devices</a>.`,
    ],
    list: WHATS_NEW,
  }),
  release: (): Mail => ({
    subject: RELEASE.subject,
    title: 'What’s new in Overlay',
    preview: `Overlay ${RELEASE.id} is out. Here’s what changed.`,
    paragraphs: [`We just released <b>Overlay ${RELEASE.id}</b>. Here’s what you can do now that you couldn’t before:`],
    list: { title: 'In this update', items: RELEASE.items },
    listFirst: true,
    closing: [
      'On your Mac, open Overlay and press <b>Update and restart</b> in the bar at the top. Everything on overlayai.dev is already updated.',
      'Something not working, or an idea for what we should build next? Just reply to this mail.',
    ],
    button: { label: 'See everything that’s new', href: `${SITE}/whats-new` },
    footnote: `You get these mails because you have an Overlay account. <a href="${SITE}/settings#notif" style="color:#8A909C">Turn off update mails</a>.`,
  }),
  review: (): Mail => ({
    subject: 'How is Overlay working for you?',
    preview: 'A line or two of feedback helps us a lot.',
    paragraphs: [
      'You’ve had Overlay for a few days, so we wanted to ask: how is it going? Whether it helped in an interview or got in the way, an honest answer helps us fix what’s wrong.',
      'You can simply reply to this mail with a line or two. Every reply is read by a person.',
    ],
    list: WHATS_NEW,
    button: { label: 'Or leave a review on GitHub', href: 'https://github.com/Gaurav06120714/overlay-ai/discussions' },
  }),
};

/** Sends one lifecycle mail at most once per person. Never throws. */
export async function sendOnce(kind: keyof typeof MAILS, userId: string): Promise<boolean> {
  // "mail3:" — older "mail:"/"mail2:" marks were left by sends that never went out (no key, then blocked SMTP).
  const key = kind === 'release' ? `mail3:release:${RELEASE.id}:${userId}` : `mail3:${kind}:${userId}`;
  let claimed = false;
  try {
    if (!transport || !env.SMTP_PASS) return false;
    const u = await adminPrisma.user.findUnique({ where: { id: userId }, select: { email: true, displayName: true, handle: true, settings: true } });
    if (!u?.email || /@overlay\.local$/.test(u.email)) return false;
    // Settings → Notifications → "Product updates" (on unless turned off).
    if (kind === 'release' && (u.settings as { notifications?: { productUpdates?: boolean } } | null)?.notifications?.productUpdates === false) return false;
    if (!(await redis.set(key, '1', 'NX'))) return false; // already sent
    claimed = true;
    const m = MAILS[kind]();
    if (kind === 'review' || kind === 'appConnected') { const p = await progressLine(userId); if (p) m.paragraphs.push(p); }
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

/** On every new sign-in: the welcome mail for a brand-new account, otherwise a sign-in alert. Never throws. */
export async function sendLoginMail(userId: string, userAgent?: string | null): Promise<void> {
  const u = await adminPrisma.user.findUnique({ where: { id: userId }, select: { createdAt: true } }).catch(() => null);
  if (!u) return;
  if (Date.now() - u.createdAt.getTime() < 10 * 60_000) await sendOnce('welcome', userId);
  else await sendSignInAlert(userId, userAgent);
}

/** "You signed in to Overlay", with device and time. Never throws. */
export async function sendSignInAlert(userId: string, userAgent?: string | null): Promise<boolean> {
  try {
    if (!transport || !env.SMTP_PASS) return false;
    const u = await adminPrisma.user.findUnique({ where: { id: userId }, select: { email: true, displayName: true, settings: true } });
    if (!u?.email || /@overlay\.local$/.test(u.email)) return false;
    // Settings → Notifications → "Sign-in alerts" (on unless turned off).
    if ((u.settings as { notifications?: { signInAlerts?: boolean } } | null)?.notifications?.signInAlerts === false) return false;
    // At most one alert a minute, so a retry or double click doesn't send two.
    if (!(await redis.set(`mail3:signin:${userId}`, '1', 'EX', 60, 'NX'))) return false;
    const when = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }) + ' IST';
    const progress = await progressLine(userId);
    const m: Mail = {
      subject: 'You signed in to Overlay',
      title: 'New sign-in to your account',
      preview: `New sign-in on ${device(userAgent)} at ${when}.`,
      paragraphs: [
        'We noticed a new sign-in to your Overlay account.',
      ],
      details: [['Device', device(userAgent)], ['Time', when]],
      closing: [
        'If this was you, there’s nothing to do.',
        `If it wasn’t, open <a href="${SITE}/settings#extsessions" style="${A}">Settings → Signed-in apps and devices</a>, sign out every device, and sign in again with Google.`,
        ...(progress ? [progress] : []),
      ],
      list: WHATS_NEW,
      footnote: 'You can turn sign-in alerts off in Settings → Notifications.',
    };
    const { html, text } = render(m, u.displayName || '');
    await transport.sendMail({ from: env.MAIL_FROM || 'Overlay <hello@overlayai.dev>', replyTo: env.MAIL_REPLY_TO || 'hello@overlayai.dev', to: u.email, subject: m.subject, html, text });
    logger.info({ userId }, 'sign-in mail sent');
    return true;
  } catch (err) {
    logger.warn({ err, userId }, 'sign-in mail failed');
    return false;
  }
}

// ponytail: fixed daily budget so a big user list can't use up the mail provider's free daily quota (100);
// the rest go out on the following days. Raise it on a paid plan.
const RELEASE_PER_DAY = 80;

/**
 * Shortly after each deploy and daily: the RELEASE mail to everyone who hasn't had this release yet. People who
 * signed up after the release went live are skipped (their welcome mail already lists what's new). Never throws.
 */
export async function sendReleaseMails(): Promise<number> {
  let sent = 0;
  try {
    if (!transport || !env.SMTP_PASS) return 0;
    if (new Date().toISOString().slice(0, 10) < RELEASE.sendFrom) return 0;
    const day = `mail3:release:day:${new Date().toISOString().slice(0, 10)}`;
    let used = Number(await redis.get(day)) || 0;
    const users = await adminPrisma.user.findMany({
      where: { email: { not: null }, createdAt: { lt: new Date(RELEASE.releasedAt) } },
      select: { id: true }, orderBy: { createdAt: 'asc' },
    });
    for (const u of users) {
      if (used >= RELEASE_PER_DAY) break;
      if (!(await sendOnce('release', u.id))) continue;
      sent++; used++;
      await redis.multi().incr(day).expire(day, 2 * 86400).exec();
      await new Promise((r) => setTimeout(r, 600)); // stay under the provider's 2 requests a second
    }
  } catch (err) {
    logger.warn({ err }, 'release mails failed');
  }
  return sent;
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

type WeekRow = { kind: string; startedAt: Date; questions: number; avgScore: number | null; rounds: unknown; review?: unknown };
type PlanDay = { day: number; focus: string; tasks: string[]; done: boolean[] };

/** The newest mock interview's week plan that still has tasks left: how far along it is and what's next. */
export function openPlan(rows: WeekRow[]): { done: number; total: number; next: PlanDay } | null {
  const r = [...rows].filter((x) => x.review).sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime())[0];
  const days = ((r?.review as { roadmap?: PlanDay[] } | undefined)?.roadmap || []).filter((d) => Array.isArray(d.tasks));
  const total = days.reduce((t, d) => t + d.tasks.length, 0), done = days.reduce((t, d) => t + d.tasks.filter((_, j) => d.done?.[j]).length, 0);
  const next = days.find((d) => d.tasks.some((_, j) => !d.done?.[j]));
  return next && total ? { done, total, next } : null;
}

/** "Your week in Overlay": this week's practice against last week's, and the weakest question to try again. Null without practice this week, unless a mock interview's week plan is still open. */
export function weeklyMail(rows: WeekRow[], now = Date.now()): Mail | null {
  const week = rows.filter((r) => r.startedAt.getTime() >= now - 7 * 86400_000);
  const before = rows.filter((r) => r.startedAt.getTime() < now - 7 * 86400_000);
  const practice = (rs: WeekRow[]) => rs.filter((r) => r.kind === 'practice');
  const avg = (rs: WeekRow[]) => {
    const s = practice(rs).filter((r) => r.avgScore != null);
    return s.length ? Math.round((s.reduce((t, r) => t + (r.avgScore as number), 0) / s.length) * 10) / 10 : null;
  };
  const answered = practice(week).reduce((t, r) => t + r.questions, 0);
  const interviews = week.length - practice(week).length;
  const plan = openPlan(rows);
  if (!answered && !interviews && !plan) return null;
  const now7 = avg(week), prev = avg(before);
  const trend = now7 != null && prev != null && now7 !== prev ? ` (${now7 > prev ? 'up' : 'down'} ${Math.abs(Math.round((now7 - prev) * 10) / 10)} from last week)` : '';
  // The weakest question this week by its latest score, newest rows first.
  const rounds = practice(week).sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime())
    .flatMap((r) => (r.rounds as { question?: string; score?: number | null }[] | null) || []);
  const latest = new Map<string, { q: string; score: number }>();
  for (const x of rounds) if (x.question && x.score != null && !latest.has(x.question.toLowerCase())) latest.set(x.question.toLowerCase(), { q: x.question, score: x.score });
  const weak = [...latest.values()].filter((w) => w.score <= 6).sort((a, b) => a.score - b.score)[0];
  return {
    subject: answered ? `Your week in Overlay: ${answered} question${answered === 1 ? '' : 's'} practised` : 'Your week in Overlay',
    title: 'Your week in Overlay',
    preview: now7 != null ? `Average score ${now7}/10 this week${trend}.` : 'Here’s how your interview practice went this week.',
    paragraphs: ['Here’s how your interview practice went this week.'],
    details: [
      ['Answered', `${answered} practice question${answered === 1 ? '' : 's'}`],
      ...(now7 != null ? [['Average', `${now7}/10${trend}`] as [string, string]] : []),
      ...(interviews ? [['Interviews', `${interviews} mock interview${interviews === 1 ? '' : 's'}`] as [string, string]] : []),
      ...(plan ? [['Your plan', `${plan.done} of ${plan.total} tasks done`] as [string, string]] : []),
    ],
    closing: [
      ...(plan ? [`Next on your plan, day ${plan.next.day}: <b>${esc(plan.next.focus)}</b>. Tick tasks off in Overlay for Mac as you go.`] : []),
      ...(weak ? [`Worth another go: <b>${esc(weak.q)}</b> (${weak.score}/10). <a href="${SITE}/app?q=${encodeURIComponent(weak.q)}#interview" style="${A}">Practise it again on the web</a>, free AI feedback included.`] : answered ? ['Every question you answered this week scored 7 or more. Keep it going.'] : []),
    ],
    button: { label: 'See your progress', href: `${SITE}/interviews` },
    footnote: `Sent on Sundays in weeks you practise or have a plan open. <a href="${SITE}/settings#notif" style="color:#8A909C">Turn off weekly progress mails</a>.`,
  };
}

/**
 * Sundays: "Your week in Overlay" to everyone who practised or had an interview in the last 7 days, once per week,
 * inside the same daily budget as the release mails. Never throws.
 */
export async function sendWeeklySummaries(now = Date.now()): Promise<number> {
  let sent = 0;
  try {
    if (!transport || !env.SMTP_PASS) return 0;
    const day = `mail3:release:day:${new Date(now).toISOString().slice(0, 10)}`; // shared daily budget
    let used = Number(await redis.get(day)) || 0;
    const rows = await adminPrisma.interviewSession.findMany({
      where: { startedAt: { gte: new Date(now - 14 * 86400_000) } },
      select: { userId: true, kind: true, startedAt: true, questions: true, avgScore: true, rounds: true, review: true },
    });
    const byUser = new Map<string, WeekRow[]>();
    for (const r of rows) byUser.set(r.userId, [...(byUser.get(r.userId) || []), r]);
    const week = new Date(now).toISOString().slice(0, 10);
    for (const [userId, rs] of byUser) {
      if (used >= RELEASE_PER_DAY) break;
      const m = weeklyMail(rs, now);
      if (!m) continue;
      const u = await adminPrisma.user.findUnique({ where: { id: userId }, select: { email: true, displayName: true, settings: true } });
      if (!u?.email || /@overlay\.local$/.test(u.email)) continue;
      if ((u.settings as { notifications?: { weeklySummary?: boolean } } | null)?.notifications?.weeklySummary === false) continue;
      const key = `mail3:weekly:${week}:${userId}`;
      if (!(await redis.set(key, '1', 'EX', 8 * 86400, 'NX'))) continue;
      try {
        const { html, text } = render(m, u.displayName || '');
        await transport.sendMail({ from: env.MAIL_FROM || 'Overlay <hello@overlayai.dev>', replyTo: env.MAIL_REPLY_TO || 'hello@overlayai.dev', to: u.email, subject: m.subject, html, text });
      } catch (err) {
        await redis.del(key).catch(() => {});
        throw err;
      }
      sent++; used++;
      await redis.multi().incr(day).expire(day, 2 * 86400).exec();
      await new Promise((r) => setTimeout(r, 600));
    }
  } catch (err) {
    logger.warn({ err }, 'weekly mails failed');
  }
  return sent;
}
