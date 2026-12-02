import { describe, it, expect, vi, afterEach } from 'vitest';
import axios from 'axios';
import {
  EMBEDDING_DIM,
  MockEmbeddings,
  OllamaEmbeddings,
  hashToken,
  mockEmbed,
  tokenize,
  toVectorLiteral,
} from '../ai-rag/embeddings';

describe('mockEmbed (deterministic hashed bag-of-words)', () => {
  it('is stable across repeated calls', () => {
    const a = mockEmbed('two pointers on a sorted array');
    const b = mockEmbed('two pointers on a sorted array');
    expect(a).toEqual(b);
  });

  it('produces unit-length vectors (L2-normalized)', () => {
    const v = mockEmbed('Dijkstra uses a priority queue min heap to relax edge distances');
    const norm = Math.sqrt(v.reduce((s, x) => s + x * x, 0));
    expect(norm).toBeCloseTo(1, 6);
    expect(v).toHaveLength(EMBEDDING_DIM);
  });

  it('never returns an all-zero vector, even for empty text', () => {
    for (const t of ['', '   ', '!!!']) {
      const v = mockEmbed(t);
      expect(v.some((x) => x !== 0)).toBe(true);
      const norm = Math.sqrt(v.reduce((s, x) => s + x * x, 0));
      expect(norm).toBeCloseTo(1, 6);
    }
  });

  it('gives different texts different directions', () => {
    const a = mockEmbed('breadth first search queue level order');
    const b = mockEmbed('dynamic programming knapsack memoization table');
    const dot = a.reduce((s, x, i) => s + x * b[i], 0);
    expect(dot).toBeLessThan(0.9);
  });

  it('is case-insensitive and punctuation-insensitive', () => {
    expect(mockEmbed('Two Pointers!')).toEqual(mockEmbed('two pointers'));
  });

  it('tokenize splits on non-alphanumerics and lowercases', () => {
    expect(tokenize('Hello, world-2!')).toEqual(['hello', 'world', '2']);
    expect(tokenize('')).toEqual([]);
  });

  it('hashToken is deterministic and in-range', () => {
    expect(hashToken('dp')).toBe(hashToken('dp'));
    expect(hashToken('dp')).not.toBe(hashToken('graph'));
    expect(hashToken('anything')).toBeLessThan(2 ** 32);
  });
});

describe('MockEmbeddings client', () => {
  it('batches texts preserving order', async () => {
    const client = new MockEmbeddings();
    const out = await client.embed(['first text', 'second very different text about graphs']);
    expect(out).toHaveLength(2);
    expect(out[0]).toEqual(mockEmbed('first text'));
    expect(out[1]).toEqual(mockEmbed('second very different text about graphs'));
  });

  it('handles the empty batch', async () => {
    await expect(new MockEmbeddings().embed([])).resolves.toEqual([]);
  });
});

describe('OllamaEmbeddings', () => {
  afterEach(() => vi.restoreAllMocks());

  it('POSTs each prompt to the native embeddings endpoint in order', async () => {
    const post = vi
      .spyOn(axios, 'post')
      .mockResolvedValueOnce({ data: { embedding: new Array(EMBEDDING_DIM).fill(0.5) } })
      .mockResolvedValueOnce({ data: { embedding: new Array(EMBEDDING_DIM).fill(0.1) } });
    const out = await new OllamaEmbeddings().embed(['q1', 'q2']);
    expect(out).toHaveLength(2);
    expect(post).toHaveBeenCalledTimes(2);
    const [url, body] = post.mock.calls[0];
    // AI_BASE_URL default ends in /v1 — the native endpoint strips it.
    expect(String(url)).toMatch(/\/api\/embeddings$/);
    expect(String(url)).not.toContain('/v1/api');
    expect(body).toMatchObject({ model: expect.any(String), prompt: 'q1' });
  });

  it('surfaces provider errors instead of silently degrading', async () => {
    vi.spyOn(axios, 'post').mockRejectedValue(new Error('ECONNREFUSED'));
    await expect(new OllamaEmbeddings().embed(['x'])).rejects.toThrow('ECONNREFUSED');
  });
});

describe('toVectorLiteral', () => {
  it('formats a pgvector text literal and validates dims', () => {
    const full = new Array(EMBEDDING_DIM).fill(0);
    full[0] = 1;
    full[1] = 0.5;
    expect(toVectorLiteral(full)).toBe(`[1,0.5,${new Array(EMBEDDING_DIM - 2).fill(0).join(',')}]`);
    expect(() => toVectorLiteral([1, 0])).toThrow(/dim mismatch/);
  });
});
