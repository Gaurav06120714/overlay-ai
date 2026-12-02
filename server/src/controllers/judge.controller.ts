import { Request, Response } from 'express';
import { JudgeService } from '../services/judge.service';
import logger from '../lib/logger';

export class JudgeController {
  // GET /api/judge/status — whether the server judge is configured.
  static status(_req: Request, res: Response): void {
    res.json({ configured: JudgeService.configured() });
  }

  // POST /api/judge/run — run source against test cases on Judge0.
  static async run(req: Request, res: Response): Promise<void> {
    try {
      const { lang, source, tests } = req.body ?? {};
      if (typeof source !== 'string' || !source.trim()) { res.status(400).json({ error: 'source is required' }); return; }
      const cases = Array.isArray(tests) ? tests : [];
      res.json(await JudgeService.run(String(lang || 'python'), source, cases));
    } catch (error) {
      if (error instanceof Error && /not configured/i.test(error.message)) {
        res.status(503).json({ error: 'Server judge not configured. Python/JS run in-browser.' });
        return;
      }
      logger.error(error, 'Judge run error');
      res.status(500).json({ error: 'Judge failed' });
    }
  }
}
