import { Request, Response } from 'express';
import { PublicService } from '../services/public.service';
import prisma from '../lib/prisma';
import logger from '../lib/logger';

export class PublicController {
  // GET /api/public/avatar/:id — serve an uploaded avatar's image bytes. Public (no auth):
  // avatars are meant to be visible to everyone (public profile, leaderboard, logged-out).
  static async getAvatar(req: Request, res: Response): Promise<void> {
    try {
      const att = await prisma.messageAttachment.findUnique({
        where: { id: req.params.id },
        select: { mime: true, data: true },
      });
      if (!att) {
        res.status(404).end();
        return;
      }
      res.setHeader('Content-Type', att.mime);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.end(Buffer.from(att.data));
    } catch (error) {
      logger.error(error, 'Error serving avatar');
      res.status(500).end();
    }
  }

  static async getProfile(req: Request, res: Response): Promise<void> {
    try {
      const { handle } = req.params;
      // optionalAuth attaches req.user when the viewer is signed in → lets the
      // profile include isFollowing/isSelf without requiring authentication.
      const profile = await PublicService.getPublicProfile(handle, req.user?.userId);
      res.json(profile);
    } catch (error: any) {
      const safeMessages: Record<string, string> = {
        'User not found': 'User not found',
        'This profile is private': 'This profile is private',
      };
      const msg = safeMessages[error.message];
      if (msg) {
        res.status(404).json({ error: msg });
        return;
      }
      logger.error(error, 'Error fetching public profile');
      res.status(500).json({ error: 'Failed to load profile' });
    }
  }
}
