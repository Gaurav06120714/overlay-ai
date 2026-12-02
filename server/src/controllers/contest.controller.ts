import { Request, Response } from 'express';
import { ContestService } from '../services/contest.service';
import logger from '../lib/logger';

// Safe, user-facing error messages → HTTP status. Anything else is a 500.
const SAFE_ERRORS: Record<string, number> = {
  'Contest not found': 404,
  'Problem not found': 404,
  'Contest name is required': 400,
  'Contest name too long': 400,
  'A contest can have at most 6 problems': 400,
  'Problem needs a title or a valid URL': 400,
  'Invalid contest status': 400,
  'Enter a valid 6-digit code': 400,
  'No contest found for that code': 404,
};

const respondError = (res: Response, error: any, log: string) => {
  const status = SAFE_ERRORS[error?.message];
  if (status) {
    res.status(status).json({ error: error.message });
    return;
  }
  logger.error(error, log);
  res.status(500).json({ error: 'Something went wrong' });
};

export class ContestController {
  // POST /api/contests — create a contest owned by the caller.
  static async create(req: Request, res: Response): Promise<void> {
    try {
      res.status(201).json(await ContestService.create(req.user!.userId, req.body ?? {}));
    } catch (error) {
      respondError(res, error, 'Create contest error');
    }
  }

  // GET /api/contests — list the caller's contests.
  static async list(req: Request, res: Response): Promise<void> {
    try {
      res.json(await ContestService.list(req.user!.userId));
    } catch (error) {
      respondError(res, error, 'List contests error');
    }
  }

  // POST /api/contests/join — join by 6-digit code (any signed-in user).
  static async join(req: Request, res: Response): Promise<void> {
    try {
      res.json(await ContestService.joinByCode(req.user!.userId, req.body?.code));
    } catch (error) {
      respondError(res, error, 'Join contest error');
    }
  }

  // GET /api/contests/:id — one contest with problems.
  static async get(req: Request, res: Response): Promise<void> {
    try {
      res.json(await ContestService.get(req.user!.userId, req.params.id));
    } catch (error) {
      respondError(res, error, 'Get contest error');
    }
  }

  // PATCH /api/contests/:id — update mutable fields / status.
  static async update(req: Request, res: Response): Promise<void> {
    try {
      res.json(await ContestService.update(req.user!.userId, req.params.id, req.body ?? {}));
    } catch (error) {
      respondError(res, error, 'Update contest error');
    }
  }

  // DELETE /api/contests/:id — delete a contest.
  static async remove(req: Request, res: Response): Promise<void> {
    try {
      res.json(await ContestService.remove(req.user!.userId, req.params.id));
    } catch (error) {
      respondError(res, error, 'Delete contest error');
    }
  }

  // POST /api/contests/:id/problems — add a problem (by URL or fields).
  static async addProblem(req: Request, res: Response): Promise<void> {
    try {
      res.status(201).json(await ContestService.addProblem(req.user!.userId, req.params.id, req.body ?? {}));
    } catch (error) {
      respondError(res, error, 'Add contest problem error');
    }
  }

  // DELETE /api/contests/:id/problems/:problemId — remove a problem.
  static async removeProblem(req: Request, res: Response): Promise<void> {
    try {
      res.json(await ContestService.removeProblem(req.user!.userId, req.params.id, req.params.problemId));
    } catch (error) {
      respondError(res, error, 'Remove contest problem error');
    }
  }
}
