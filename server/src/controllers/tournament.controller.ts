import { Request, Response } from 'express';
import { TournamentService } from '../services/tournament.service';
import logger from '../lib/logger';

const SAFE_ERRORS: Record<string, number> = {
  'Tournament name is required': 400,
  'Tournament name too long': 400,
  'Enter a valid 6-digit code': 400,
  'Arena name is required': 400,
  'Tournament not found': 404,
  'No tournament found for that code': 404,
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

export class TournamentController {
  // POST /api/tournaments
  static async create(req: Request, res: Response): Promise<void> {
    try {
      res.status(201).json(await TournamentService.create(req.user!.userId, { name: req.body?.name }));
    } catch (error) {
      respondError(res, error, 'Create tournament error');
    }
  }

  // POST /api/tournaments/join  { code }
  static async join(req: Request, res: Response): Promise<void> {
    try {
      res.json(await TournamentService.joinByCode(req.user!.userId, req.body?.code));
    } catch (error) {
      respondError(res, error, 'Join tournament error');
    }
  }

  // GET /api/tournaments
  static async list(req: Request, res: Response): Promise<void> {
    try {
      res.json(await TournamentService.list(req.user!.userId));
    } catch (error) {
      respondError(res, error, 'List tournaments error');
    }
  }

  // GET /api/tournaments/:id
  static async get(req: Request, res: Response): Promise<void> {
    try {
      res.json(await TournamentService.get(req.user!.userId, req.params.id));
    } catch (error) {
      respondError(res, error, 'Get tournament error');
    }
  }

  // POST /api/tournaments/:id/arenas — owner adds a new arena under the tournament.
  static async addArena(req: Request, res: Response): Promise<void> {
    try {
      const out = await TournamentService.addArena(req.user!.userId, req.params.id, {
        name: req.body?.name,
        platform: req.body?.platform,
        durationMin: req.body?.durationMin,
      });
      res.status(201).json(out);
    } catch (error) {
      respondError(res, error, 'Add tournament arena error');
    }
  }

  // DELETE /api/tournaments/:id
  static async remove(req: Request, res: Response): Promise<void> {
    try {
      res.json(await TournamentService.remove(req.user!.userId, req.params.id));
    } catch (error) {
      respondError(res, error, 'Delete tournament error');
    }
  }
}
