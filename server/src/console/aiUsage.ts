// Records one row per AI request for the AI analytics page. No prompt or answer text, only sizes and timings.
import { adminPrisma } from '../lib/prisma';
import logger from '../lib/logger';

export interface AiUsage {
  // 'user' rows are one per request, what the person saw (model = answered | busy | limited), apart from the
  // per-provider attempt rows; analytics keep them out of the provider totals.
  provider: string; model: string; source: 'server' | 'mac' | 'user'; feature?: string | null; userId?: string | null;
  ok: boolean; latencyMs: number; tokensIn?: number; tokensOut?: number; errorCode?: string | null;
}

const queue: AiUsage[] = [];
let timer: NodeJS.Timeout | null = null;

async function flush(): Promise<void> {
  timer = null;
  const batch = queue.splice(0, 500);
  if (!batch.length) return;
  try {
    await adminPrisma.aiRequestLog.createMany({
      data: batch.map((u) => ({
        provider: u.provider.slice(0, 40), model: u.model.slice(0, 80), source: u.source, feature: u.feature?.slice(0, 40) ?? null,
        userId: u.userId ?? null, ok: u.ok, latencyMs: Math.max(0, Math.round(u.latencyMs)), tokensIn: Math.max(0, Math.round(u.tokensIn ?? 0)),
        tokensOut: Math.max(0, Math.round(u.tokensOut ?? 0)), errorCode: u.errorCode?.slice(0, 40) ?? null,
      })),
    });
  } catch (err) { logger.debug({ err }, 'ai usage write failed'); }
}

/** Batched (1 s) so a burst of answers costs one insert. */
export function recordAiUsage(u: AiUsage): void {
  queue.push(u);
  if (queue.length > 5000) queue.splice(0, queue.length - 5000);
  if (!timer) { timer = setTimeout(() => { void flush(); }, 1000); timer.unref?.(); }
}

/** Rough token estimate when a provider doesn't report usage (≈4 characters per token). */
export const estimateTokens = (chars: number) => Math.ceil(chars / 4);

/**
 * Estimated cost in US dollars per million tokens (input, output). The free chain's providers cost nothing on
 * their free tiers; the list prices show what the same traffic would cost on a paid plan. Override with
 * AI_PRICES="provider:in:out,...".
 */
export const LIST_PRICES: Record<string, [number, number]> = {
  groq: [0.15, 0.6], cerebras: [0.25, 0.69], gemini: [0.1, 0.4], nvidia: [0.2, 0.6], openrouter: [0, 0],
  mistral: [0.1, 0.3], github: [0.4, 1.6], openai: [0.4, 1.6], claude: [3, 15], anthropic: [3, 15], ollama: [0, 0], overlay: [0, 0],
};
export function priceFor(provider: string): [number, number] {
  const custom = (process.env.AI_PRICES || '').split(',').map((s) => s.split(':')).find(([p]) => p?.toLowerCase() === provider.toLowerCase());
  if (custom && custom.length === 3) return [Number(custom[1]) || 0, Number(custom[2]) || 0];
  return LIST_PRICES[provider.toLowerCase()] ?? [0, 0];
}
