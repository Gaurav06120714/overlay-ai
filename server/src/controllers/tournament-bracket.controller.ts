import { Request, Response } from 'express';
import { TournamentBracketService } from '../services/tournament/tournament-bracket.service';
import logger from '../lib/logger';

const SAFE_ERRORS: Record<string, number> = {
  'Tournament not found': 404,
  'Match not found': 404,
  'Only the owner can start this tournament': 403,
  'Tournament already started': 409,
  'Need at least two participants': 400,
  'A tournament needs at least two participants': 400,
  'Winner must be a player in the match': 400,
  'Not allowed to report this match': 403,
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

export class TournamentBracketController {
  // POST /api/tournaments/:id/start
  static async start(req: Request, res: Response): Promise<void> {
    try {
      res.json(await TournamentBracketService.start(req.user!.userId, req.params.id));
    } catch (error) {
      respondError(res, error, 'Tournament start error');
    }
  }

  // GET /api/tournaments/:id/bracket
  static async bracket(req: Request, res: Response): Promise<void> {
    try {
      res.json(await TournamentBracketService.getBracket(req.params.id));
    } catch (error) {
      respondError(res, error, 'Tournament bracket error');
    }
  }

  // POST /api/tournaments/:id/matches/:matchId/report  { winnerId }
  static async report(req: Request, res: Response): Promise<void> {
    try {
      const winnerId = req.body?.winnerId;
      if (typeof winnerId !== 'string') {
        res.status(400).json({ error: 'winnerId is required' });
        return;
      }
      res.json(await TournamentBracketService.report(req.user!.userId, req.params.id, req.params.matchId, winnerId));
    } catch (error) {
      respondError(res, error, 'Tournament report error');
    }
  }
}
