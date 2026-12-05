import { Request, Response } from 'express';
import { ConnectionService } from '../services/connection.service';
import { NotificationService } from '../services/notification.service';
import { StatsService } from '../services/stats.service';
import { PlatformVerificationService } from '../services/platform-verification.service';
import { PlatformType } from '@prisma/client';
import logger from '../lib/logger';
import { redis } from '../lib/redis';

const PLATFORM_LABELS: Record<string, string> = {
  leetcode: 'LeetCode',
  codeforces: 'Codeforces',
  codechef: 'CodeChef',
  hackerrank: 'HackerRank',
};

// Allowlist for verification errors — mirrors the SAFE_ERRORS pattern in the other
// controllers. Only these client-designed messages are echoed; anything else
// (Prisma failures, TypeErrors, upstream scrapes) must NOT leak internals, and a
// 400 would misreport server faults as client errors → log + generic 500 instead.
const SAFE_VERIFY_ERRORS: Record<string, number> = {
  'Connect this platform first': 400,
  'Start verification first': 400,
};

const respondVerifyError = (res: Response, error: any, fallback: string): void => {
  const status = SAFE_VERIFY_ERRORS[error?.message];
  if (status) {
    res.status(status).json({ error: error.message });
    return;
  }
  logger.error(error, `Platform verification error: ${fallback}`);
  res.status(500).json({ error: 'Something went wrong' });
};

export class PlatformController {
  static async addConnection(req: Request, res: Response): Promise<void> {
    try {
      const { platform, username, sessionToken } = req.body;
      const userId = req.user!.userId;

      if (!platform || !username || !Object.values(PlatformType).includes(platform)) {
        res.status(400).json({ error: 'Valid platform and username are required' });
        return;
      }

      // Validate that the user actually exists on the platform
      let isValid = false;
      try {
        if (platform === PlatformType.leetcode) {
          const { LeetCodeService } = require('../services/platforms/leetcode');
          isValid = (await LeetCodeService.getStats(username)) !== null;
        } else if (platform === PlatformType.codeforces) {
          const { CodeforcesService } = require('../services/platforms/codeforces');
          isValid = (await CodeforcesService.getStats(username)) !== null;
        } else if (platform === PlatformType.codechef) {
          const { CodeChefService } = require('../services/platforms/codechef.service');
          isValid = (await CodeChefService.getStats(username)) !== null;
        } else if (platform === PlatformType.hackerrank) {
          const { HackerRankService } = require('../services/platforms/hackerrank.service');
          isValid = (await HackerRankService.getStats(username)) !== null;
        }
      } catch (err) {
        logger.warn({ err, platform, username }, 'Validation check failed');
      }

      if (!isValid) {
        res.status(400).json({ error: `No ${PLATFORM_LABELS[platform] || platform} profile found for "${username}". Check the spelling in your profile link.` });
        return;
      }

      const connection = await ConnectionService.addConnection(userId, platform as PlatformType, username, sessionToken);
      // Emit a real notification for this event (best-effort, never blocks the response).
      NotificationService.create(
        userId,
        'system',
        `${PLATFORM_LABELS[platform] || platform} connected`,
        `Your ${PLATFORM_LABELS[platform] || platform} profile @${username} is now linked.`,
      ).catch((e) => logger.warn({ e }, 'notification emit failed'));
      
      // Invalidate stats cache so the dashboard immediately updates
      StatsService.clearCache(userId);
      try { await redis.del(`stats:${userId}`); } catch { /* non-fatal */ }
      // Fetch the new platform's data now, in the background, so the dashboard shows it within seconds
      // instead of waiting for the next scheduled refresh (every 10 min).
      void StatsService.getAggregatedStats(userId, true).catch((e) => logger.warn({ e, userId }, 'first stats fetch failed'));

      res.status(201).json(connection);
    } catch (error: any) {
      logger.error(error, 'Add connection error');
      res.status(409).json({ error: 'This platform is already connected or the username is invalid.' });
    }
  }

  static async listConnections(req: Request, res: Response): Promise<void> {
    try {
      const userId = req.user!.userId;
      const connections = await ConnectionService.listConnections(userId);
      res.json(connections);
    } catch (error) {
      res.status(500).json({ error: 'Failed to list connections' });
    }
  }

  static async startVerify(req: Request, res: Response): Promise<void> {
    try {
      const { platform } = req.params;
      if (!Object.values(PlatformType).includes(platform as PlatformType)) {
        res.status(400).json({ error: 'Unknown platform' });
        return;
      }
      const result = await PlatformVerificationService.startVerification(req.user!.userId, platform as PlatformType);
      res.json(result);
    } catch (error: any) {
      respondVerifyError(res, error, 'start verification');
    }
  }

  static async checkVerify(req: Request, res: Response): Promise<void> {
    try {
      const { platform } = req.params;
      if (!Object.values(PlatformType).includes(platform as PlatformType)) {
        res.status(400).json({ error: 'Unknown platform' });
        return;
      }
      const result = await PlatformVerificationService.checkVerification(req.user!.userId, platform as PlatformType);
      res.json(result);
    } catch (error: any) {
      respondVerifyError(res, error, 'check verification');
    }
  }

  static async verifyExtension(req: Request, res: Response): Promise<void> {
    try {
      const { platform } = req.params;
      const { handle } = req.body;
      if (!Object.values(PlatformType).includes(platform as PlatformType)) {
        res.status(400).json({ error: 'Unknown platform' });
        return;
      }
      if (!handle || typeof handle !== 'string') {
        res.status(400).json({ error: 'handle is required' });
        return;
      }
      const result = await PlatformVerificationService.verifyViaExtension(req.user!.userId, platform as PlatformType, handle);
      res.json(result);
    } catch (error: any) {
      respondVerifyError(res, error, 'extension verify');
    }
  }

  static async removeConnection(req: Request, res: Response): Promise<void> {
    try {
      const { platform } = req.params;
      const userId = req.user!.userId;
      
      await ConnectionService.removeConnection(userId, platform as PlatformType);
      
      // Invalidate stats cache so the dashboard immediately updates
      StatsService.clearCache(userId);
      try { await redis.del(`stats:${userId}`); } catch { /* non-fatal */ }

      res.status(204).send();
    } catch (error) {
      res.status(500).json({ error: 'Failed to remove connection' });
    }
  }
}
