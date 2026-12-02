import { Request, Response } from 'express';
import { AiService, HintLevel, AiProblem } from '../services/ai.service';
import { StatsService } from '../services/stats.service';
import { redis } from '../lib/redis';
import logger from '../lib/logger';

const LEVELS: HintLevel[] = ['beginner', 'intermediate', 'advanced'];

// Anti-abuse: cap hints per user PER PROBLEM so nobody can farm a full solution
// out of the assistant by asking repeatedly. The global rate-limit (ai.routes)
// only bounds request frequency; this bounds total help on a single problem.
const MAX_HINTS_PER_PROBLEM = 5;
const HINT_WINDOW_SEC = 2 * 60 * 60; // ~contest length

function problemKey(title: string): string {
  return title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
}

/**
 * Count a hint for (user, problem) and report whether the cap is exceeded.
 * Redis-backed with a rolling window; fails OPEN (never blocks) if Redis is down.
 */
async function takeHintQuota(userId: string, title: string): Promise<{ used: number; remaining: number; blocked: boolean }> {
  const key = `ai:hints:${userId}:${problemKey(title)}`;
  try {
    const used = await redis.incr(key);
    if (used === 1) await redis.expire(key, HINT_WINDOW_SEC);
    const remaining = Math.max(0, MAX_HINTS_PER_PROBLEM - used);
    return { used, remaining, blocked: used > MAX_HINTS_PER_PROBLEM };
  } catch {
    return { used: 0, remaining: MAX_HINTS_PER_PROBLEM, blocked: false }; // fail open
  }
}

function readProblem(body: any): AiProblem | null {
  const title = typeof body?.problem?.title === 'string' ? body.problem.title.trim() : '';
  if (!title) return null;
  return {
    title,
    difficulty: body.problem.difficulty,
    statementHtml: body.problem.statementHtml,
    tags: Array.isArray(body.problem.tags) ? body.problem.tags.slice(0, 10) : undefined,
  };
}

export class AiController {
  // POST /api/ai/hint — live-contest hint (never a full solution).
  static async hint(req: Request, res: Response): Promise<void> {
    try {
      const problem = readProblem(req.body);
      if (!problem) { res.status(400).json({ error: 'problem.title is required' }); return; }
      const level: HintLevel = LEVELS.includes(req.body?.level) ? req.body.level : 'beginner';

      // Anti hint-farming: cap total hints per user per problem.
      const quota = await takeHintQuota(req.user!.userId, problem.title);
      if (quota.blocked) {
        res.status(429).json({
          error: 'hint_limit_reached',
          message: `You've used all ${MAX_HINTS_PER_PROBLEM} hints for this problem. Give it another try on your own!`,
          remaining: 0,
        });
        return;
      }

      res.json({ hint: await AiService.hint(problem, level, req.body?.code), remaining: quota.remaining });
    } catch (error) {
      logger.error(error, 'AI hint error');
      res.status(500).json({ error: 'Something went wrong' });
    }
  }

  // POST /api/ai/analyze — post-contest analysis (full solution allowed).
  static async analyze(req: Request, res: Response): Promise<void> {
    try {
      const problem = readProblem(req.body);
      if (!problem) { res.status(400).json({ error: 'problem.title is required' }); return; }
      res.json({ analysis: await AiService.analyze(problem, req.body?.code) });
    } catch (error) {
      logger.error(error, 'AI analyze error');
      res.status(500).json({ error: 'Something went wrong' });
    }
  }

  // POST /api/ai/tags — infer topic tags for a problem.
  static async tags(req: Request, res: Response): Promise<void> {
    try {
      const problem = readProblem(req.body);
      if (!problem) { res.status(400).json({ error: 'problem.title is required' }); return; }
      res.json(await AiService.tagTopics(problem)); // { topics, model }
    } catch (error) {
      logger.error(error, 'AI tags error');
      res.status(500).json({ error: 'Something went wrong' });
    }
  }

  // POST /api/ai/explain — explain the user's own accepted solution (walkthrough + complexity).
  static async explain(req: Request, res: Response): Promise<void> {
    try {
      const problem = readProblem(req.body);
      if (!problem) { res.status(400).json({ error: 'problem.title is required' }); return; }
      const code = typeof req.body?.code === 'string' ? req.body.code : '';
      res.json(await AiService.explain(problem, code)); // { text, model }
    } catch (error) {
      logger.error(error, 'AI explain error');
      res.status(500).json({ error: 'Something went wrong' });
    }
  }

  // GET /api/ai/recommend — "what should I solve next?" from the user's stats profile.
  static async recommend(req: Request, res: Response): Promise<void> {
    try {
      const userId = req.user!.userId;
      const stats = await StatsService.getAggregatedStats(userId);
      let easy = 0, medium = 0, hard = 0;
      const platforms: string[] = [];
      for (const [name, p] of Object.entries(stats?.platforms || {})) {
        platforms.push(name);
        easy += (p as any).easy || 0;
        medium += (p as any).medium || 0;
        hard += (p as any).hard || 0;
      }
      const result = await AiService.recommend({
        totalSolved: stats?.totalSolved || 0,
        easy,
        medium,
        hard,
        platforms,
      });
      res.json(result); // { text, model }
    } catch (error) {
      logger.error(error, 'AI recommend error');
      res.status(500).json({ error: 'Something went wrong' });
    }
  }

  // POST /api/ai/classify — chat integrity guard (blocks full-code messages).
  static async classify(req: Request, res: Response): Promise<void> {
    try {
      const text = typeof req.body?.text === 'string' ? req.body.text : '';
      res.json(await AiService.classifyMessage(text));
    } catch (error) {
      logger.error(error, 'AI classify error');
      res.status(500).json({ error: 'Something went wrong' });
    }
  }
}
