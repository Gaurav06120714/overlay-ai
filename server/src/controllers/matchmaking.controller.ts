import { Request, Response } from 'express';
import { MatchmakingService } from '../services/arena/matchmaking.service';
import { AntiCheatService } from '../services/anticheat.service';
import prisma from '../lib/prisma';
import logger from '../lib/logger';

const REVIEWER_ROLES = new Set(['moderator', 'admin', 'super_admin']);

export class MatchmakingController {
  // POST /api/arenas/matchmaking/join
  static async join(req: Request, res: Response): Promise<void> {
    try {
      const platform = typeof req.body?.platform === 'string' ? req.body.platform : undefined;
      res.json(await MatchmakingService.join(req.user!.userId, { platform }));
    } catch (error) {
      logger.error(error, 'Matchmaking join error');
      res.status(500).json({ error: 'Something went wrong' });
    }
  }

  // POST /api/arenas/matchmaking/leave
  static async leave(req: Request, res: Response): Promise<void> {
    try {
      res.json(await MatchmakingService.leave(req.user!.userId));
    } catch (error) {
      logger.error(error, 'Matchmaking leave error');
      res.status(500).json({ error: 'Something went wrong' });
    }
  }

  // GET /api/arenas/matchmaking/status
  static async status(req: Request, res: Response): Promise<void> {
    try {
      res.json(await MatchmakingService.status(req.user!.userId));
    } catch (error) {
      logger.error(error, 'Matchmaking status error');
      res.status(500).json({ error: 'Something went wrong' });
    }
  }

  // GET /api/arenas/:id/anticheat  (admins/moderators only — similarity review)
  static async anticheat(req: Request, res: Response): Promise<void> {
    try {
      const me = await prisma.user.findUnique({ where: { id: req.user!.userId }, select: { role: true } });
      if (!me || !REVIEWER_ROLES.has(me.role)) {
        res.status(403).json({ error: 'Admin or moderator role required' });
        return;
      }
      res.json(await AntiCheatService.getArenaSuspicion(req.params.id));
    } catch (error) {
      logger.error(error, 'Arena anti-cheat review error');
      res.status(500).json({ error: 'Something went wrong' });
    }
  }
}
