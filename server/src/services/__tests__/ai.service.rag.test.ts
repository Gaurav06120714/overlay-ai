// RAG grounding wired into ai.service (docs/OWN_LLM_PLAN.md Phase 4).
// Verifies retrieved corpus chunks are injected into the LLM prompt, and that
// retrieval always fails open (a retrieval error never breaks the AI call).
//
// A real model must be selected for grounding to run (mock ignores context), so
// AI_PROVIDER is forced before ai.service is imported, and axios is mocked so no
// network call is made.
import { describe, it, expect, vi, beforeEach } from 'vitest';

// vi.hoisted runs before the imports below (plain statements run after them, too late for env.ts, which
// would then take AI_PROVIDER from the developer's local .env).
vi.hoisted(() => {
  process.env.AI_PROVIDER = 'ollama';
  process.env.AI_BASE_URL = 'http://localhost:11434/v1';
});

vi.mock('axios');
vi.mock('../ai-rag/ai-rag.service', () => ({
  AiRagService: { retrieve: vi.fn() },
}));

import axios from 'axios';
import { AiRagService } from '../ai-rag/ai-rag.service';
import { AiService } from '../ai.service';

const mockedPost = vi.mocked(axios.post);
const mockedRetrieve = vi.mocked(AiRagService.retrieve);

function lastUserPrompt(): string {
  const body = mockedPost.mock.calls.at(-1)?.[1] as { messages: { role: string; content: string }[] };
  return body.messages.find((m) => m.role === 'user')!.content;
}

beforeEach(() => {
  vi.clearAllMocks();
  mockedPost.mockResolvedValue({ data: { choices: [{ message: { content: 'ok' } }] } });
});

describe('AiService RAG grounding', () => {
  it('injects retrieved chunks into the hint prompt', async () => {
    mockedRetrieve.mockResolvedValue([
      { id: 'x:1', sourceType: 'problem_statement', sourceId: 'x', platform: 'leetcode', content: 'USE A MIN-HEAP', score: 0.9 },
    ]);
    await AiService.hint({ title: 'K closest points' }, 'intermediate');
    expect(mockedRetrieve).toHaveBeenCalledOnce();
    expect(lastUserPrompt()).toContain('USE A MIN-HEAP');
    expect(lastUserPrompt()).toContain('Reference material');
  });

  it('adds no reference block when the corpus is empty', async () => {
    mockedRetrieve.mockResolvedValue([]);
    await AiService.explain({ title: 'Two sum' }, 'def f(): pass');
    expect(lastUserPrompt()).not.toContain('Reference material');
  });

  it('fails open when retrieval throws — the AI call still runs', async () => {
    mockedRetrieve.mockRejectedValue(new Error('pgvector table missing'));
    const out = await AiService.analyze({ title: 'Edit distance' }, 'code');
    expect(out).toBe('ok');
    expect(lastUserPrompt()).not.toContain('Reference material');
  });
});
