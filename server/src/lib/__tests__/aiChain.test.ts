import { describe, it, expect, beforeEach } from 'vitest';
import { chainComplete, chainFromEnv, resetSkips, ChainError } from '../aiChain';

const env = { GROQ_API_KEY: 'g', GEMINI_API_KEY: 'm', OPENROUTER_API_KEY: 'o' };
const ok = (text: string) => new Response(JSON.stringify({ choices: [{ message: { content: text } }] }), { status: 200 });
const msgs = [{ role: 'user' as const, content: 'hi' }];

describe('free AI chain', () => {
  beforeEach(() => resetSkips());

  it('uses only providers with a key, fastest first, and honours <NAME>_MODELS', () => {
    const c = chainFromEnv({ ...env, GEMINI_MODELS: 'gemini-x' });
    expect(c.map((x) => x.provider.name)).toEqual(['Groq', 'Groq', 'Gemini', 'OpenRouter', 'OpenRouter']);
    expect(c.find((x) => x.provider.name === 'Gemini')?.model).toBe('gemini-x');
  });

  it('falls through rate limits, overload, empty replies and timeouts to the next provider', async () => {
    const seen: string[] = [];
    const fetchFn = (async (_url: string, init: RequestInit) => {
      const model = JSON.parse(String(init.body)).model as string;
      seen.push(model);
      if (model === 'openai/gpt-oss-120b') return new Response('{}', { status: 429 });
      if (model === 'openai/gpt-oss-20b') return new Response('{}', { status: 503 });
      if (model === 'gemini-3.5-flash-lite') return ok('   ');
      if (model === 'gemini-3.1-flash-lite') throw Object.assign(new Error('t'), { name: 'TimeoutError' });
      return ok('answer from openrouter');
    }) as typeof fetch;
    const r = await chainComplete(msgs, { env, fetchFn });
    expect(r).toEqual({ text: 'answer from openrouter', by: 'OpenRouter/baidu/ernie-5.5-flash-preview:free' });
    expect(seen.length).toBe(5);

    // The rate-limited model is skipped next time; the rest are tried again.
    seen.length = 0;
    await chainComplete(msgs, { env, fetchFn });
    expect(seen).not.toContain('openai/gpt-oss-120b');
  });

  it('skips a provider whose key is rejected or unpaid, and reports everything when all fail', async () => {
    const fetchFn = (async () => new Response('{}', { status: 402 })) as unknown as typeof fetch;
    await expect(chainComplete(msgs, { env: { MISTRAL_API_KEY: 'x' }, fetchFn })).rejects.toBeInstanceOf(ChainError);
    await expect(chainComplete(msgs, { env: { MISTRAL_API_KEY: 'x' }, fetchFn })).rejects.toThrow(/skipped/);
    await expect(chainComplete(msgs, { env: {}, fetchFn })).rejects.toThrow(/no AI keys configured/);
  });
});
