// Interviews and practice runs from Overlay for Mac, so the website can show them. The app sends scores and the
// AI recap, never the transcript (see electron/sync.ts). Every route is the signed-in person's own data only.
import { Router, Request, Response } from 'express';
import { z } from 'zod';
import prisma from '../lib/prisma';
import { requireAuth } from '../middlewares/auth.middleware';
import { rateLimit } from '../middlewares/rateLimit.middleware';
import logger from '../lib/logger';

const router = Router();
router.use(requireAuth);

const Round = z.object({ question: z.string().max(400), score: z.number().min(0).max(10).nullable(), seconds: z.number().min(0).max(36000) });
const Review = z.object({
  score: z.number().min(0).max(100), verdict: z.string().max(40), why: z.string().max(600),
  wpm: z.number().min(0).max(1000).nullable(), fillers: z.number().int().min(0).max(100000),
  roadmap: z.array(z.object({ day: z.number().int().min(1).max(7), focus: z.string().max(160), tasks: z.array(z.string().max(300)).max(4), done: z.array(z.boolean()).max(4) })).max(7),
});
export const Item = z.object({
  clientId: z.string().min(1).max(200),
  kind: z.enum(['practice', 'interview']),
  title: z.string().max(120),
  mode: z.enum(['general', 'coding', 'behavioral', 'system_design', 'hr']).nullish(),
  startedAt: z.number().int().min(0).max(1e14), // ms since 1970
  durationSec: z.number().int().min(0).max(86400).nullish(),
  questions: z.number().int().min(0).max(500),
  avgScore: z.number().min(0).max(10).nullish(),
  rounds: z.array(Round).max(200).nullish(),
  recap: z.string().max(12000).nullish(),
  review: Review.nullish(),
});
// role: the target role from the app's settings ("" when cleared), kept in User.settings.targetRole so the website
// weights readiness the same way the app does. Absent = leave it as it is (older apps don't send it).
const Body = z.object({ items: z.array(Item).max(50), role: z.string().max(120).optional() });

/** POST /api/interviews/sync — create or update up to 50 items (keyed by the app's clientId), and the target role. */
router.post('/sync', rateLimit({ windowSec: 60, max: 30, keyPrefix: 'interview-sync' }), async (req: Request, res: Response) => {
  const parsed = Body.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'Invalid sessions', details: parsed.error.issues.slice(0, 3) }); return; }
  const userId = req.user!.userId;
  try {
    const { role } = parsed.data;
    if (role !== undefined) {
      const u = await prisma.user.findUnique({ where: { id: userId }, select: { settings: true } });
      const settings = { ...((u?.settings as Record<string, unknown> | null) ?? {}), targetRole: role.replace(/[\u0000-\u001f]/g, ' ').trim() };
      await prisma.user.update({ where: { id: userId }, data: { settings } });
    }
    await prisma.$transaction(parsed.data.items.map((i) => {
      const data = {
        kind: i.kind, title: i.title || (i.kind === 'practice' ? 'Practice' : 'Interview'), mode: i.mode ?? null,
        startedAt: new Date(i.startedAt), durationSec: i.durationSec ?? null, questions: i.questions,
        avgScore: i.avgScore ?? null, rounds: i.rounds ?? undefined, recap: i.recap ?? null, review: i.review ?? undefined,
      };
      return prisma.interviewSession.upsert({ where: { userId_clientId: { userId, clientId: i.clientId } }, create: { userId, clientId: i.clientId, ...data }, update: data });
    }));
    res.json({ ok: true, saved: parsed.data.items.length });
  } catch (err) {
    logger.error({ err, userId }, 'interview sync failed');
    res.status(500).json({ error: 'Could not save sessions' });
  }
});

/** GET /api/interviews — the newest 300, newest first, and the target role synced from the app. */
router.get('/', async (req: Request, res: Response) => {
  const [items, u] = await Promise.all([
    prisma.interviewSession.findMany({
      where: { userId: req.user!.userId }, orderBy: { startedAt: 'desc' }, take: 300,
      select: { id: true, kind: true, title: true, mode: true, startedAt: true, durationSec: true, questions: true, avgScore: true, rounds: true, recap: true, review: true },
    }),
    prisma.user.findUnique({ where: { id: req.user!.userId }, select: { settings: true } }),
  ]);
  const role = (u?.settings as { targetRole?: unknown } | null)?.targetRole;
  res.json({ items, role: typeof role === 'string' ? role : '' });
});

/** DELETE /api/interviews/:id — remove one from the website (the copy on the Mac stays). */
router.delete('/:id', async (req: Request, res: Response) => {
  const { count } = await prisma.interviewSession.deleteMany({ where: { id: String(req.params.id), userId: req.user!.userId } });
  res.status(count ? 200 : 404).json({ ok: !!count });
});

export default router;
