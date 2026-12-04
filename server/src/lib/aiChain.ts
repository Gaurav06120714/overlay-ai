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

const skipped = (id: string, provider: string) => (skipUntil.get(id) ?? 0) > now() || (skipUntil.get(provider) ?? 0) > now();
function noteFailure(id: string, provider: string, res: Response): void {
  if (res.status === 429) skipUntil.set(id, now() + (Number(res.headers.get('retry-after')) || 60) * 1000);
  if ([401, 402, 403].includes(res.status)) skipUntil.set(provider, now() + 10 * 60_000);
}

/** One provider attempt, for usage analytics (no message text). Set by the server at start-up. */
export interface AiAttempt { provider: string; model: string; ok: boolean; latencyMs: number; tokensIn: number; tokensOut: number; errorCode: string | null; feature?: string; userId?: string | null }
let observer: ((a: AiAttempt) => void) | null = null;
export function setAiObserver(fn: ((a: AiAttempt) => void) | null): void { observer = fn; }
function observe(a: AiAttempt): void { try { observer?.(a); } catch { /* analytics never breaks an answer */ } }
const promptChars = (m: ChatMessage[]) => m.reduce((s, x) => s + x.content.length, 0);
export interface AiMeta { feature?: string; userId?: string | null }

export class ChainError extends Error {
  constructor(public tried: string[]) { super(`All free AI providers failed (${tried.join('; ')})`); }
}

/** One answer from the first provider that gives one. Never throws for a single provider's failure. */
export async function chainComplete(
  messages: ChatMessage[],
  opts: { maxTokens?: number; timeoutMs?: number; env?: Env; fetchFn?: typeof fetch; meta?: AiMeta } = {},
): Promise<{ text: string; by: string }> {
  const f = opts.fetchFn ?? fetch;
  const tried: string[] = [];
  for (const { provider, model, key } of chainFromEnv(opts.env)) {
    const id = `${provider.name}/${model}`;
    if (skipped(id, provider.name)) { tried.push(`${id}: skipped`); continue; }
    const t0 = Date.now();
    const base = { provider: provider.name, model, feature: opts.meta?.feature, userId: opts.meta?.userId ?? null };
    const fail = (code: string) => observe({ ...base, ok: false, latencyMs: Date.now() - t0, tokensIn: Math.ceil(promptChars(messages) / 4), tokensOut: 0, errorCode: code });
    try {
      const res = await f(`${provider.baseURL}/chat/completions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        // At least 1,024: several free models "think" first, and a small budget is used up before any answer.
        body: JSON.stringify({ ...provider.extra, model, messages, max_tokens: Math.max(opts.maxTokens ?? 800, 1024) }),
        signal: AbortSignal.timeout(opts.timeoutMs ?? 15000),
      });
      if (!res.ok) { noteFailure(id, provider.name, res); tried.push(`${id}: ${res.status}`); fail(`http_${res.status}`); continue; }
      const data = (await res.json()) as { choices?: { message?: { content?: string } }[]; usage?: { prompt_tokens?: number; completion_tokens?: number } };
      const text = (data.choices?.[0]?.message?.content ?? '').trim();
      if (!text) { tried.push(`${id}: empty`); fail('empty'); continue; } // reasoning-only replies etc.
      observe({ ...base, ok: true, latencyMs: Date.now() - t0, tokensIn: data.usage?.prompt_tokens ?? Math.ceil(promptChars(messages) / 4),
        tokensOut: data.usage?.completion_tokens ?? Math.ceil(text.length / 4), errorCode: null });
      return { text, by: id };
    } catch (err) {
      const timeout = (err as Error).name === 'TimeoutError';
      tried.push(`${id}: ${timeout ? 'timeout' : (err as Error).message}`);
      fail(timeout ? 'timeout' : 'network');
    }
  }
  throw new ChainError(tried.length ? tried : ['no AI keys configured']);
}

/** The text pieces of an OpenAI-style server-sent-event stream. */
async function* sseDeltas(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    buf += dec.decode(value, { stream: true });
    let nl;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1);
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (data === '[DONE]') return;
      try {
        const t = (JSON.parse(data) as { choices?: { delta?: { content?: string } }[] }).choices?.[0]?.delta?.content;
        if (t) yield t;
      } catch { /* a keep-alive or partial line: skip */ }
    }
  }
}

/**
 * Streams one answer from the first provider that starts one, word by word. A provider that fails before its
 * first word is skipped for the next; once words have been sent, a later failure just ends the answer there
 * (the words can't be taken back). `timeoutMs` is the wait for the first word; the whole answer gets 90 s.
 */
export async function chainStream(
  messages: ChatMessage[],
  onText: (text: string, by: string) => void,
  opts: { maxTokens?: number; timeoutMs?: number; env?: Env; fetchFn?: typeof fetch; signal?: AbortSignal; meta?: AiMeta } = {},
): Promise<{ by: string; cut?: boolean }> {
  const f = opts.fetchFn ?? fetch;
  const tried: string[] = [];
  for (const { provider, model, key } of chainFromEnv(opts.env)) {
    if (opts.signal?.aborted) break;
    const id = `${provider.name}/${model}`;
    if (skipped(id, provider.name)) { tried.push(`${id}: skipped`); continue; }
    const ctl = new AbortController();
    const firstWord = setTimeout(() => ctl.abort(), opts.timeoutMs ?? 15000);
    const whole = setTimeout(() => ctl.abort(), 90_000);
    opts.signal?.addEventListener('abort', () => ctl.abort(), { once: true });
    let started = false;
    const t0 = Date.now(); let outChars = 0;
    const base = { provider: provider.name, model, feature: opts.meta?.feature, userId: opts.meta?.userId ?? null, tokensIn: Math.ceil(promptChars(messages) / 4) };
    const done = (ok: boolean, code: string | null) => observe({ ...base, ok, latencyMs: Date.now() - t0, tokensOut: Math.ceil(outChars / 4), errorCode: code });
    try {
      const res = await f(`${provider.baseURL}/chat/completions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...provider.extra, model, messages, stream: true, max_tokens: Math.max(opts.maxTokens ?? 800, 1024) }),
        signal: ctl.signal,
      });
      if (!res.ok || !res.body) { noteFailure(id, provider.name, res); tried.push(`${id}: ${res.status}`); done(false, `http_${res.status}`); continue; }
      for await (const t of sseDeltas(res.body)) {
        if (!started) { started = true; clearTimeout(firstWord); }
        outChars += t.length;
        onText(t, id);
      }
      if (started) { done(true, null); return { by: id }; }
      tried.push(`${id}: empty`); done(false, 'empty');
    } catch (err) {
      if (started) { done(true, 'cut'); return { by: id, cut: true }; }
      tried.push(`${id}: ${ctl.signal.aborted ? 'timeout' : (err as Error).message}`);
      done(false, opts.signal?.aborted ? 'cancelled' : ctl.signal.aborted ? 'timeout' : 'network');
    } finally {
      clearTimeout(firstWord); clearTimeout(whole);
    }
  }
  throw new ChainError(tried.length ? tried : ['no AI keys configured']);
}
