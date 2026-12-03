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
  id: '1.6.6',
  subject: 'New in Overlay: free AI with no setup, faster answers, Study Buddy',
  items: [
    '<b>Your interview progress on overlayai.dev.</b> Signed in to the Mac app, your practice scores and interview recaps show on the new <b>Interviews</b> page, with a chart of how your score is moving. Transcripts never leave your Mac.',
    '<b>Free AI with nothing to set up.</b> In the Mac app, sign in with Google and choose <b>Overlay cloud</b> under AI models. No key, no download.',
    '<b>Faster answers.</b> Answers now appear word by word as they’re written, and each one shows the question it answers.',
    '<b>Study Buddy</b> on overlayai.dev: a study-only chat that knows your solved problems and helps with DSA, CS subjects and interview prep.',  ],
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
      `1. <b>Connect your coding profiles</b> (LeetCode, Codeforces, CodeChef or HackerRank) on the <a href="${SITE}/connect" style="${A}">Connect page</a>, so all your stats show in one place.<br>2. <b>Run a mock interview</b> <a href="${SITE}/app" style="${A}">in your browser</a>, built from your resume.<br>3. <b>Get the free <a href="${SITE}/download" style="${A}">Mac app</a></b>. It listens to your interview or call and shows answers in a small window that screen sharing leaves out.`,
    ],
    list: WHATS_NEW,
    button: { label: 'Open your dashboard', href: `${SITE}/dashboard` },
  }),
  download: (): Mail => ({
    subject: 'Setting up Overlay for Mac',
    preview: 'Install it, sign in, and you’re ready in about five minutes.',
    paragraphs: [
      'Thanks for downloading Overlay for Mac. Here’s how to get it running:',
      `1. Open <b>Overlay.dmg</b> and drag Overlay into Applications. The first time, macOS may ask you to allow it in System Settings → Privacy &amp; Security, because Overlay isn’t notarized yet.<br>2. Click <b>Sign in with Google</b> at the bottom of the sidebar.<br>3. Under <b>AI models</b>, choose <b>Overlay cloud</b>: free, with nothing to install. (Prefer everything to stay on your Mac? Choose Ollama instead.)<br>4. Add your resume under <b>Interview</b>, then press <b>Start</b>.`,
      'The <b>Ready?</b> list on the Interview page shows anything still missing, with a button to fix it.',
    ],
    button: { label: 'See the full setup guide', href: `${SITE}/download` },
    footnote: `If the download didn’t start: <a href="${DMG}" style="color:#6B7180">download Overlay.dmg</a>.`,
  }),
  appConnected: (): Mail => ({
    subject: 'Overlay for Mac is now signed in',
    preview: 'Your Mac app is connected to your account.',
    paragraphs: [
      'Your Mac app is now signed in to your Overlay account. That turns on two things: <b>Overlay cloud</b>, the free AI that needs no setup, and answers that follow your own solutions when an interviewer asks a problem you’ve already solved.',
      'Two shortcuts worth remembering: <b>⌃Space</b> shows or hides the popup, and <b>⌃↵</b> answers the last question.',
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
 * signed up in the last 3 days are skipped (their welcome mail already lists what's new). Never throws.
 */
export async function sendReleaseMails(): Promise<number> {
  let sent = 0;
  try {
    if (!transport || !env.SMTP_PASS) return 0;
    const day = `mail3:release:day:${new Date().toISOString().slice(0, 10)}`;
    let used = Number(await redis.get(day)) || 0;
    const users = await adminPrisma.user.findMany({
      where: { email: { not: null }, createdAt: { lt: new Date(Date.now() - 3 * 86400_000) } },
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
