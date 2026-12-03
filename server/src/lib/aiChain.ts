// Free AI chain: several free LLM APIs (all OpenAI-compatible) tried fastest first. When one is rate-limited,
// overloaded, slow or broken, the next answers, so a busy free tier never means "no answer".
// Keys live only in the server's environment (Render dashboard / local .env), never in the app or the pages.
//
// Order and models were picked by measuring them (Dec 2026): Groq ~0.6 s, Cerebras, Gemini Flash-Lite ~1 s,
// NVIDIA, OpenRouter ~1.6 s, Mistral, GitHub Models. Each provider's models can be overridden with
// <NAME>_MODELS="a,b" without a code change, since free model lists change often.

export interface ChatMessage { role: 'system' | 'user' | 'assistant'; content: string }
/** `extra`: provider-specific request fields (e.g. NVIDIA's thinking switch). */
export interface Provider { name: string; baseURL: string; keyEnv: string; models: string[]; extra?: Record<string, unknown> }

export const PROVIDERS: Provider[] = [
  { name: 'Groq', baseURL: 'https://api.groq.com/openai/v1', keyEnv: 'GROQ_API_KEY', models: ['openai/gpt-oss-120b', 'openai/gpt-oss-20b'] },
  { name: 'Cerebras', baseURL: 'https://api.cerebras.ai/v1', keyEnv: 'CEREBRAS_API_KEY', models: ['gpt-oss-120b', 'llama-3.3-70b'] },
  { name: 'Gemini', baseURL: 'https://generativelanguage.googleapis.com/v1beta/openai', keyEnv: 'GEMINI_API_KEY', models: ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'] },
  // Thinking off: measured 0.9 s instead of 4.5 s (Lightning), 0.7 s instead of 2.3 s (Bolt). Mistral Large 4 on
  // NVIDIA's free endpoint didn't answer within 40 s, so it isn't in the chain.
  { name: 'NVIDIA', baseURL: 'https://integrate.api.nvidia.com/v1', keyEnv: 'NVIDIA_API_KEY', models: ['nvidia/nemotron-3.5-lightning-30b-a3b', 'minimaxai/minimax-m3.1-flash', 'nvidia/nemotron-3.5-bolt-e4b'],
    extra: { chat_template_kwargs: { enable_thinking: false } } },
  { name: 'OpenRouter', baseURL: 'https://openrouter.ai/api/v1', keyEnv: 'OPENROUTER_API_KEY', models: ['baidu/ernie-5.5-flash-preview:free', 'nvidia/nemotron-3.5-lightning:free'] },
  { name: 'Mistral', baseURL: 'https://api.mistral.ai/v1', keyEnv: 'MISTRAL_API_KEY', models: ['mistral-small-latest'] },
  { name: 'GitHub', baseURL: 'https://models.github.ai/inference', keyEnv: 'GITHUB_MODELS_TOKEN', models: ['openai/gpt-4.1-mini'] },
];

type Env = Record<string, string | undefined>;

/** The provider/model pairs this server has keys for, in the order they're tried. */
export function chainFromEnv(e: Env = process.env): { provider: Provider; model: string; key: string }[] {
  return PROVIDERS.flatMap((p) => {
    const key = e[p.keyEnv]?.trim();
    if (!key) return [];
    const override = e[`${p.name.toUpperCase()}_MODELS`]?.split(',').map((m) => m.trim()).filter(Boolean);
    return (override?.length ? override : p.models).map((model) => ({ provider: p, model, key }));
  });
}

// Skips after a failure: a rate-limited model for a minute (or what the provider says), a provider whose key is
// rejected or unpaid for ten minutes. In-memory: a restart simply tries everything again.
const skipUntil = new Map<string, number>();
const now = () => Date.now();
export function resetSkips(): void { skipUntil.clear(); }

export class ChainError extends Error {
  constructor(public tried: string[]) { super(`All free AI providers failed (${tried.join('; ')})`); }
}

/** One answer from the first provider that gives one. Never throws for a single provider's failure. */
export async function chainComplete(
  messages: ChatMessage[],
  opts: { maxTokens?: number; timeoutMs?: number; env?: Env; fetchFn?: typeof fetch } = {},
): Promise<{ text: string; by: string }> {
  const f = opts.fetchFn ?? fetch;
  const tried: string[] = [];
  for (const { provider, model, key } of chainFromEnv(opts.env)) {
    const id = `${provider.name}/${model}`;
    if ((skipUntil.get(id) ?? 0) > now() || (skipUntil.get(provider.name) ?? 0) > now()) { tried.push(`${id}: skipped`); continue; }
    try {
      const res = await f(`${provider.baseURL}/chat/completions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        // At least 1,024: several free models "think" first, and a small budget is used up before any answer.
        body: JSON.stringify({ ...provider.extra, model, messages, max_tokens: Math.max(opts.maxTokens ?? 800, 1024) }),
        signal: AbortSignal.timeout(opts.timeoutMs ?? 15000),
      });
      if (!res.ok) {
        if (res.status === 429) skipUntil.set(id, now() + (Number(res.headers.get('retry-after')) || 60) * 1000);
        if ([401, 402, 403].includes(res.status)) skipUntil.set(provider.name, now() + 10 * 60_000);
        tried.push(`${id}: ${res.status}`);
        continue;
      }
      const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
      const text = (data.choices?.[0]?.message?.content ?? '').trim();
      if (!text) { tried.push(`${id}: empty`); continue; } // reasoning-only replies etc.
      return { text, by: id };
    } catch (err) {
      tried.push(`${id}: ${(err as Error).name === 'TimeoutError' ? 'timeout' : (err as Error).message}`);
    }
  }
  throw new ChainError(tried.length ? tried : ['no AI keys configured']);
}
