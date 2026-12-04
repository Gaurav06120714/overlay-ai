import { adminPrisma } from '../lib/prisma';
import logger from '../lib/logger';

/**
 * Plans gifted from admin.overlayai.dev are stored as a Subscription with provider "gift" and an end date
 * (null = forever). When the end date passes, the account goes back to Free.
 */
export const GIFT_PROVIDER = 'gift';

/** Ends this person's gifted plan if it has run out. Cheap: one indexed read. */
export async function expireGiftIfDue(userId: string): Promise<boolean> {
  const sub = await adminPrisma.subscription.findUnique({ where: { userId }, select: { provider: true, status: true, currentPeriodEnd: true } });
  if (!sub || sub.provider !== GIFT_PROVIDER || sub.status !== 'active' || !sub.currentPeriodEnd || sub.currentPeriodEnd > new Date()) return false;
  await adminPrisma.$transaction([
    adminPrisma.subscription.update({ where: { userId }, data: { status: 'canceled', canceledAt: new Date() } }),
    adminPrisma.user.update({ where: { id: userId }, data: { plan: 'free' } }),
    adminPrisma.notification.create({ data: { userId, type: 'system', title: 'Your gifted plan has ended', body: 'You are back on the Free plan. Thanks for trying it!' } }),
  ]);
  return true;
}

/** Hourly sweep: ends every gifted plan whose time is up. */
export async function expireDueGifts(): Promise<number> {
  const due = await adminPrisma.subscription.findMany({
    where: { provider: GIFT_PROVIDER, status: 'active', currentPeriodEnd: { lt: new Date() } },
    select: { userId: true }, take: 500,
  });
  let n = 0;
  for (const { userId } of due) {
    try { if (await expireGiftIfDue(userId)) n++; } catch (err) { logger.warn({ err, userId }, 'gift expiry failed'); }
  }
  return n;
}
