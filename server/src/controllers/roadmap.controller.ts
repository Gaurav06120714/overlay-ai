import { Request, Response } from 'express';
import { RoadmapService } from '../services/roadmap.service';
import logger from '../lib/logger';

export class RoadmapController {
  // GET /api/roadmap — profile, progress, level overview, and available sheets.
  static async overview(req: Request, res: Response): Promise<void> {
    const userId = req.user!.userId;
    const [profile, progress] = await Promise.all([
      RoadmapService.getProfile(userId),
      RoadmapService.getProgress(userId),
    ]);
    res.json({
      profile: {
        prefLang: profile.prefLang,
        level: profile.level,
        unlockedLevels: profile.unlockedLevels,
        activeSheet: profile.activeSheet,
      },
      levels: RoadmapService.levelsOverview(profile.unlockedLevels, profile.prefLang),
      sheets: RoadmapService.getSheetRegistry(profile.prefLang),
      progress,
    });
  }

  // POST /api/roadmap/profile — set language + level + active sheet (onboarding).
  static async setProfile(req: Request, res: Response): Promise<void> {
    try {
      const { prefLang, level, activeSheet } = req.body ?? {};
      const p = await RoadmapService.setProfile(
        req.user!.userId,
        String(prefLang || 'python'),
        String(level || 'beginner'),
        activeSheet ? String(activeSheet) : undefined,
      );
      res.json({ prefLang: p.prefLang, level: p.level, unlockedLevels: p.unlockedLevels, activeSheet: p.activeSheet });
    } catch (e) {
      const status = (e as { status?: number }).status ?? 500;
      res.status(status).json({ error: (e as Error).message });
    }
  }

  // GET /api/roadmap/sheet/:level — the sheet, if unlocked.
  static async sheet(req: Request, res: Response): Promise<void> {
    const level = req.params.level;
    const profile = await RoadmapService.getProfile(req.user!.userId);
    const sheet = RoadmapService.getSheet(level, profile.prefLang, profile.activeSheet);
    if (!sheet) { res.status(404).json({ error: 'Unknown level or sheet' }); return; }
    // For leveled sheets (gfg_core), enforce the gate lock.
    if (profile.activeSheet === 'gfg_core' && !RoadmapService.isUnlocked(profile.unlockedLevels, level)) {
      res.status(403).json({ error: 'locked', message: 'Pass the placement test to unlock this level.' });
      return;
    }
    res.json({ sheet });
  }

  // GET /api/roadmap/sheets — list all available sheets (for the picker UI).
  static async sheets(req: Request, res: Response): Promise<void> {
    const profile = await RoadmapService.getProfile(req.user!.userId);
    res.json({ sheets: RoadmapService.getSheetRegistry(profile.prefLang) });
  }

  // POST /api/roadmap/progress — toggle a problem done/undone.
  static async progress(req: Request, res: Response): Promise<void> {
    const { itemKey, done } = req.body ?? {};
    if (typeof itemKey !== 'string' || !itemKey) { res.status(400).json({ error: 'itemKey required' }); return; }
    res.json(await RoadmapService.toggleProgress(req.user!.userId, itemKey, Boolean(done)));
  }

  // GET /api/roadmap/gate/:level — the test questions (answers stripped).
  static gate(req: Request, res: Response): void {
    const gate = RoadmapService.getGate(req.params.level);
    if (!gate) { res.status(404).json({ error: 'No gate test for this level' }); return; }
    res.json({ gate });
  }

  // POST /api/roadmap/gate/:level — grade the test, unlock on pass.
  static async submitGate(req: Request, res: Response): Promise<void> {
    try {
      const { mcqAnswers, code, lang } = req.body ?? {};
      const result = await RoadmapService.gradeGate(req.user!.userId, req.params.level, {
        mcqAnswers: Array.isArray(mcqAnswers) ? mcqAnswers.map(Number) : [],
        code: String(code || ''),
        lang: String(lang || 'python'),
      });
      res.json(result);
    } catch (e) {
      const status = (e as { status?: number }).status ?? 500;
      if (status === 500) logger.error(e, 'Gate grade error');
      res.status(status).json({ error: (e as Error).message });
    }
  }
}
