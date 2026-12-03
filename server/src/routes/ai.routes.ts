import { Router, Request, Response } from 'express';
import { chainComplete, ChainError, type ChatMessage } from '../lib/aiChain';
import { AiController } from '../controllers/ai.controller';
import { requireAuth } from '../middlewares/auth.middleware';
import { rateLimit } from '../middlewares/rateLimit.middleware';

const router = Router();

// Auth required — AI calls cost money and must be attributable to a user.
router.use(requireAuth);

// Tight limits: prevent hint-farming / classifier abuse.
const hintLimiter = rateLimit({ windowSec: 60, max: 20, keyPrefix: 'ai-hint' });
const classifyLimiter = rateLimit({ windowSec: 60, max: 60, keyPrefix: 'ai-classify' });

router.post('/hint', hintLimiter, AiController.hint);
router.post('/analyze', hintLimiter, AiController.analyze);
router.post('/explain', hintLimiter, AiController.explain);
router.post('/tags', classifyLimiter, AiController.tags);
router.post('/classify', classifyLimiter, AiController.classify);
// Personalised "what to solve next" — cheap (mock heuristic or one short completion).
router.get('/recommend', hintLimiter, AiController.recommend);

// ── "Overlay cloud": an OpenAI-compatible endpoint over the free AI chain, for the Mac app (and any page) ──
// Signed-in people only (the app sends its account token), so the free provider quotas are shared fairly:
// 20 questions a minute and 400 a day per person. The keys never leave this server.
const chatMinute = rateLimit({ windowSec: 60, max: 20, keyPrefix: 'ai-chat-min' });
const chatDay = rateLimit({ windowSec: 86400, max: 400, keyPrefix: 'ai-chat-day' });

router.get('/v1/models', (_req, res) => { res.json({ object: 'list', data: [{ id: 'overlay', object: 'model', owned_by: 'overlay' }] }); });

router.post('/v1/chat/completions', chatMinute, chatDay, async (req: Request, res: Response) => {
  const messages = (req.body?.messages ?? []) as ChatMessage[];
  if (!Array.isArray(messages) || !messages.length || messages.length > 60) {
    res.status(400).json({ error: { message: 'Send 1–60 messages.' } }); return;
  }
  try {
    const { text, by } = await chainComplete(messages, { maxTokens: Math.min(Number(req.body?.max_tokens) || 1500, 4000), timeoutMs: 20000 });
    const id = `chatcmpl-${Date.now().toString(36)}`;
    if (req.body?.stream) {
      // One chunk with the whole answer: the free APIs answer in about a second, and every client that reads
      // OpenAI streams (the Mac app included) handles it unchanged.
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.write(`data: ${JSON.stringify({ id, object: 'chat.completion.chunk', model: by, choices: [{ index: 0, delta: { role: 'assistant', content: text }, finish_reason: null }] })}\n\n`);
      res.write(`data: ${JSON.stringify({ id, object: 'chat.completion.chunk', model: by, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })}\n\n`);
      res.end('data: [DONE]\n\n');
      return;
    }
    res.json({ id, object: 'chat.completion', model: by, choices: [{ index: 0, message: { role: 'assistant', content: text }, finish_reason: 'stop' }] });
  } catch (err) {
    res.status(503).json({ error: { message: 'All free AI providers are busy right now. Try again in a minute.', detail: err instanceof ChainError ? err.tried : undefined } });
  }
});

export default router;
