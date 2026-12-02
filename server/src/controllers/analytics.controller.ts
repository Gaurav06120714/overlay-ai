import { Request, Response } from 'express';
import { AnalyticsService } from '../services/analytics.service';

export class AnalyticsController {
  // POST /api/analytics/track — record a funnel event. optionalAuth (fires pre-login too).
  static async track(req: Request, res: Response): Promise<void> {
    const event = typeof req.body?.event === 'string' ? req.body.event : '';
    await AnalyticsService.track(event);
    res.status(204).end(); // fire-and-forget; unknown events are silently ignored
  }

  // GET /api/analytics/funnel — aggregate funnel counts (auth required).
  static async funnel(_req: Request, res: Response): Promise<void> {
    res.json({ funnel: await AnalyticsService.summary() });
  }
}
