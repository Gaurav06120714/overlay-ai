// Delivers admin announcements as in-app notifications (one row per recipient, tagged with the announcement id
// so the console can show delivered / read counts). Scheduled ones are picked up by a once-a-minute job.
import { Prisma } from '@prisma/client';
import { adminPrisma } from '../lib/prisma';
import logger from '../lib/logger';

export async function deliverAnnouncement(id: string): Promise<number> {
  // Claim it first so two server instances (or a retry) never send twice.
  const claimed = await adminPrisma.announcement.updateMany({ where: { id, status: { in: ['draft', 'scheduled'] } }, data: { status: 'sending' } });
  if (!claimed.count) return 0;
  const a = await adminPrisma.announcement.findUniqueOrThrow({ where: { id } });
  const filter = a.audience === 'users' ? Prisma.sql`AND id = ANY(${a.userIds})`
    : ['free', 'pro', 'max'].includes(a.audience) ? Prisma.sql`AND plan = ${a.audience}::"PlanType"` : Prisma.empty;
  try {
    const n = await adminPrisma.$executeRaw`
      INSERT INTO notifications (id, "userId", type, title, body, "createdAt", "announcementId")
      SELECT gen_random_uuid()::text, id, 'system'::"NotificationType", ${a.title}, ${a.body}, now(), ${a.id}
      FROM users WHERE "deletedAt" IS NULL ${filter}`;
    await adminPrisma.announcement.update({ where: { id }, data: { status: 'sent', sentAt: new Date(), recipients: n } });
    return n;
  } catch (err) {
    await adminPrisma.announcement.update({ where: { id }, data: { status: a.scheduledAt ? 'scheduled' : 'draft' } }).catch(() => {});
    throw err;
  }
}

export async function deliverDueAnnouncements(): Promise<number> {
  const due = await adminPrisma.announcement.findMany({ where: { status: 'scheduled', scheduledAt: { lte: new Date() } }, select: { id: true }, take: 20 });
  let sent = 0;
  for (const { id } of due) {
    try { sent += await deliverAnnouncement(id); } catch (err) { logger.error({ err, id }, 'announcement delivery failed'); }
  }
  return sent;
}
