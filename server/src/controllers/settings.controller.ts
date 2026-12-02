import { Request, Response } from 'express';
import { SettingsService } from '../services/settings.service';
import logger from '../lib/logger';

export class SettingsController {
  static async getSettings(req: Request, res: Response): Promise<void> {
    try {
      if (!req.user?.userId) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
      }
      const settings = await SettingsService.getSettings(req.user.userId);
      res.json(settings);
    } catch (err: any) {
      logger.error({ err }, 'Failed to get settings');
      res.status(500).json({ error: 'Failed to load settings' });
    }
  }

  static async exportData(req: Request, res: Response): Promise<void> {
    try {
      if (!req.user?.userId) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
      }
      const data = await SettingsService.exportUserData(req.user.userId);
      res.setHeader('Content-Disposition', 'attachment; filename="overlay-export.json"');
      res.json(data);
    } catch (err: any) {
      logger.error({ err }, 'Failed to export user data');
      res.status(500).json({ error: 'Failed to export data' });
    }
  }

  static async deleteAccount(req: Request, res: Response): Promise<void> {
    try {
      if (!req.user?.userId) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
      }
      await SettingsService.deleteAccount(req.user.userId);
      // Sign the (now non-existent) user out.
      res.clearCookie('cv_access', { path: '/' });
      res.clearCookie('cv_refresh', { path: '/' });
      res.json({ ok: true });
    } catch (err: any) {
      logger.error({ err }, 'Failed to delete account');
      res.status(500).json({ error: 'Failed to delete account' });
    }
  }

  static async uploadAvatar(req: Request, res: Response): Promise<void> {
    try {
      if (!req.user?.userId) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
      }
      const origin = `${req.protocol}://${req.get('host')}`;
      const result = await SettingsService.setAvatar(req.user.userId, req.body?.dataUrl, origin);
      res.json(result);
    } catch (err: any) {
      logger.error({ err }, 'Failed to upload avatar');
      const known = /image|large|Empty|allowed/i.test(err?.message || '');
      res.status(known ? 400 : 500).json({ error: known ? err.message : 'Failed to upload avatar' });
    }
  }

  static async updateSettings(req: Request, res: Response): Promise<void> {
    try {
      if (!req.user?.userId) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
      }
      
      const payload = req.body;
      const updatedSettings = await SettingsService.updateSettings(req.user.userId, payload);
      res.json(updatedSettings);
    } catch (err: any) {
      logger.error({ err }, 'Failed to update settings');
      const knownValidation = err.message === 'Handle is already taken' || err.message?.includes('Handle can only');
      if (knownValidation) {
        res.status(400).json({ error: err.message });
      } else {
        res.status(500).json({ error: 'Failed to update settings' });
      }
    }
  }
}
