import { Request, Response } from 'express';
import { OfficialContestService } from '../services/contest/official-contest.service';
import { ContestHintService } from '../services/contest/contest-hint.service';
import { ContestAnalyticsService } from '../services/contest/contest-analytics.service';
import { UserAnalyticsService } from '../services/contest/user-analytics.service';
import { AntiCheatService } from '../services/anticheat.service';
import prisma from '../lib/prisma';
import logger from '../lib/logger';
import type { HintTier } from '../services/ai.service';

const REVIEWER_ROLES = new Set(['moderator', 'admin', 'super_admin']);

// Safe, user-facing messages → HTTP status. Anything else becomes a 500.
const SAFE_ERRORS: Record<string, number> = {
  'You do not have permission to create official contests': 403,
  'Contest name is required': 400,
  'Contest not found': 404,
  'Problem not found in this contest': 404,
  'Registration is not open for this contest': 409,
  'This contest is full': 409,
  'Register for the contest before submitting': 403,
  'The contest is not accepting submissions right now': 409,
  'Source code is required': 400,
  'Submission too large': 413,
  'That language is not allowed for this problem': 400,
  'AI hints are disabled for this contest': 403,
  'That hint level is not allowed': 400,
  'Hint limit reached for this contest': 429,
  'Participant not found': 404,
};

function respondError(res: Response, error: unknown, log: string): void {
  const message = error instanceof Error ? error.message : '';
  const status = SAFE_ERRORS[message];
  if (status) {
    res.status(status).json({ error: message });
    return;
  }
  logger.error(error, log);
  res.status(500).json({ error: 'Something went wrong' });
}

// Coerce optional ISO date strings from the body.
const asDate = (v: unknown): Date | undefined => {
  if (typeof v !== 'string') return undefined;
  const d = new Date(v);
  return isNaN(d.getTime()) ? undefined : d;
};

export class OfficialContestController {
  // POST /api/contests/official
  static async create(req: Request, res: Response): Promise<void> {
    try {
      const b = req.body ?? {};
      const contest = await OfficialContestService.createOfficial(req.user!.userId, {
        name: b.name,
        slug: b.slug,
        description: b.description,
        scoring: b.scoring,
        penaltyMinutes: b.penaltyMinutes,
        durationMin: b.durationMin,
        registrationStartsAt: asDate(b.registrationStartsAt),
        registrationEndsAt: asDate(b.registrationEndsAt),
        scheduledStartAt: asDate(b.scheduledStartAt),
        maxParticipants: b.maxParticipants,
        ratingEligible: b.ratingEligible,
        problems: b.problems,
      });
      res.status(201).json(contest);
    } catch (error) {
      respondError(res, error, 'Create official contest error');
    }
  }

  // POST /api/contests/:id/register
  static async register(req: Request, res: Response): Promise<void> {
    try {
      res.json(await OfficialContestService.register(req.user!.userId, req.params.id));
    } catch (error) {
      respondError(res, error, 'Contest register error');
    }
  }

  // POST /api/contests/:id/submit
  static async submit(req: Request, res: Response): Promise<void> {
    try {
      const b = req.body ?? {};
      if (!b.contestProblemId || !b.language) {
        res.status(400).json({ error: 'contestProblemId and language are required' });
        return;
      }
      res.status(201).json(
        await OfficialContestService.submit(req.user!.userId, req.params.id, b.contestProblemId, b.language, b.sourceCode ?? ''),
      );
    } catch (error) {
      respondError(res, error, 'Contest submit error');
    }
  }

  // GET /api/contests/:id/standings
  static async standings(req: Request, res: Response): Promise<void> {
    try {
      res.json(await OfficialContestService.standings(req.params.id));
    } catch (error) {
      respondError(res, error, 'Contest standings error');
    }
  }

  // GET /api/contests/:id/problems  (official — hidden tests stripped)
  static async problems(req: Request, res: Response): Promise<void> {
    try {
      res.json(await OfficialContestService.listProblems(req.user!.userId, req.params.id));
    } catch (error) {
      respondError(res, error, 'Contest problems error');
    }
  }

  // GET /api/contests/:id/my-submissions
  static async mySubmissions(req: Request, res: Response): Promise<void> {
    try {
      res.json(await OfficialContestService.mySubmissions(req.user!.userId, req.params.id));
    } catch (error) {
      respondError(res, error, 'Contest submissions error');
    }
  }

  // GET /api/contests/:id/results  (final ranked results after finalization)
  static async results(req: Request, res: Response): Promise<void> {
    try {
      res.json(await OfficialContestService.results(req.params.id));
    } catch (error) {
      respondError(res, error, 'Contest results error');
    }
  }

  // GET /api/contests/history  (caller's contest history)
  static async history(req: Request, res: Response): Promise<void> {
    try {
      res.json(await OfficialContestService.contestHistory(req.user!.userId));
    } catch (error) {
      respondError(res, error, 'Contest history error');
    }
  }

  // GET /api/contests/rating  (caller's rating timeline)
  static async ratingHistory(req: Request, res: Response): Promise<void> {
    try {
      res.json(await OfficialContestService.ratingHistory(req.user!.userId));
    } catch (error) {
      respondError(res, error, 'Rating history error');
    }
  }

  // POST /api/contests/:id/hint  { contestProblemId, level, userCode? }
  static async hint(req: Request, res: Response): Promise<void> {
    try {
      const b = req.body ?? {};
      const level = Number(b.level) as HintTier;
      if (!b.contestProblemId || ![1, 2, 3, 4].includes(level)) {
        res.status(400).json({ error: 'contestProblemId and a level of 1–4 are required' });
        return;
      }
      res.json(await ContestHintService.hint(req.user!.userId, req.params.id, b.contestProblemId, level, b.userCode));
    } catch (error) {
      respondError(res, error, 'Contest hint error');
    }
  }

  // GET /api/contests/:id/anticheat  (admins/moderators only — evidence review)
  static async anticheat(req: Request, res: Response): Promise<void> {
    try {
      if (!(await isReviewer(req.user!.userId))) {
        res.status(403).json({ error: 'Admin or moderator role required' });
        return;
      }
      res.json(await AntiCheatService.getContestSuspicion(req.params.id));
    } catch (error) {
      respondError(res, error, 'Anti-cheat review error');
    }
  }

  // POST /api/contests/:id/anticheat/action  { userId, action: warn|disqualify|clear, reason? }
  static async anticheatAction(req: Request, res: Response): Promise<void> {
    try {
      if (!(await isReviewer(req.user!.userId))) {
        res.status(403).json({ error: 'Admin or moderator role required' });
        return;
      }
      const { userId, action, reason } = req.body ?? {};
      if (typeof userId !== 'string' || !['warn', 'disqualify', 'clear'].includes(action)) {
        res.status(400).json({ error: 'userId and a valid action (warn|disqualify|clear) are required' });
        return;
      }
      res.json(await AntiCheatService.actOnParticipant(req.user!.userId, req.params.id, userId, action, reason));
    } catch (error) {
      respondError(res, error, 'Anti-cheat action error');
    }
  }

  // GET /api/contests/:id/analytics  (owner or admin/moderator — Phase 10)
  static async analytics(req: Request, res: Response): Promise<void> {
    try {
      const contest = await prisma.contest.findUnique({ where: { id: req.params.id }, select: { ownerId: true } });
      const owner = contest?.ownerId === req.user!.userId;
      if (!owner && !(await isReviewer(req.user!.userId))) {
        res.status(403).json({ error: 'Only the contest owner or an admin can view analytics' });
        return;
      }
      res.json(await ContestAnalyticsService.getAnalytics(req.params.id));
    } catch (error) {
      respondError(res, error, 'Contest analytics error');
    }
  }

  // GET /api/contests/performance  (the caller's own performance analytics)
  static async performance(req: Request, res: Response): Promise<void> {
    try {
      res.json(await UserAnalyticsService.getPerformance(req.user!.userId));
    } catch (error) {
      respondError(res, error, 'User performance error');
    }
  }
}

async function isReviewer(userId: string): Promise<boolean> {
  const me = await prisma.user.findUnique({ where: { id: userId }, select: { role: true } });
  return !!me && REVIEWER_ROLES.has(me.role);
}
