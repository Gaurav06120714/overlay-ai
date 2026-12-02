import { Request, Response } from 'express';
import { GameService } from '../services/game.service';
import logger from '../lib/logger';

const SAFE_ERRORS: Record<string, number> = {
  'Invalid score': 400,
  'Invalid tile': 400,
  'Invalid badge': 400,
  'Badge already owned': 400,
  'Not enough coins': 400,
  'Badge not owned': 400,
  'Invalid amount': 400,
  'User not found': 404,
  'Cannot send to yourself': 400,
  'You can only send coins to friends (people you follow)': 400,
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

export class GameController {
  static async myScore(req: Request, res: Response): Promise<void> {
    try {
      const data = await GameService.myScore(req.user!.userId, '2048');
      res.json(data);
    } catch (error: any) {
      respondError(res, error, 'Error fetching 2048 score');
    }
  }

  static async submitScore(req: Request, res: Response): Promise<void> {
    try {
      const { score, bestTile } = req.body;
      if (typeof score !== 'number' || typeof bestTile !== 'number') {
        res.status(400).json({ error: 'Score and bestTile must be numbers' });
        return;
      }
      
      const updated = await GameService.submitScore(req.user!.userId, '2048', score, bestTile);
      res.json(updated);
    } catch (error: any) {
      respondError(res, error, 'Error submitting 2048 score');
    }
  }

  static async leaderboard(req: Request, res: Response): Promise<void> {
    try {
      const data = await GameService.leaderboard('2048');
      res.json(data);
    } catch (error: any) {
      respondError(res, error, 'Error fetching 2048 leaderboard');
    }
  }

  static async wallet(req: Request, res: Response): Promise<void> {
    try {
      res.json(await GameService.getWallet(req.user!.userId));
    } catch (error: any) {
      respondError(res, error, 'Error fetching wallet');
    }
  }

  static async redeem(req: Request, res: Response): Promise<void> {
    try {
      res.json(await GameService.redeemBadge(req.user!.userId, String(req.body?.badgeId || '')));
    } catch (error: any) {
      respondError(res, error, 'Error redeeming badge');
    }
  }

  static async selectBadge(req: Request, res: Response): Promise<void> {
    try {
      const badgeId = req.body?.badgeId ?? null;
      res.json(await GameService.selectBadge(req.user!.userId, badgeId === null ? null : String(badgeId)));
    } catch (error: any) {
      respondError(res, error, 'Error selecting badge');
    }
  }

  static async sendCoins(req: Request, res: Response): Promise<void> {
    try {
      res.json(await GameService.sendCoins(req.user!.userId, String(req.body?.toHandle || ''), Number(req.body?.amount), req.body?.message != null ? String(req.body.message) : undefined));
    } catch (error: any) {
      respondError(res, error, 'Error sending coins');
    }
  }

  static async coinsLeaderboard(req: Request, res: Response): Promise<void> {
    try {
      res.json(await GameService.coinsLeaderboard());
    } catch (error: any) {
      respondError(res, error, 'Error fetching coins leaderboard');
    }
  }

  static async onlineUsers(req: Request, res: Response): Promise<void> {
    try {
      res.json(await GameService.onlineUsers(req.user!.userId));
    } catch (error: any) {
      respondError(res, error, 'Error fetching online users');
    }
  }
}
