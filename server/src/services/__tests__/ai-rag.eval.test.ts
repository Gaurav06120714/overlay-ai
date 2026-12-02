import { describe, it, expect } from 'vitest';
import { chunkText } from '../ai-rag/ai-rag.service';
import { evaluateRetrieval, summarize, EvalCase } from '../ai-rag/eval';
import { RetrievedChunk } from '../ai-rag/ai-rag.service';

describe('chunkText (~800 chars, 100 overlap)', () => {
  it('returns short text as a single chunk', () => {
    expect(chunkText('hello world')).toEqual(['hello world']);
    expect(chunkText('   ')).toEqual([]);
  });

  it('splits long text into windows of at most ~size chars with overlap', () => {
    const text = Array.from({ length: 200 }, (_, i) => `word${i}`).join(' ');
    const chunks = chunkText(text, 100, 20);
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(100);
    // Windows overlap: the last word of a chunk reappears in the next one.
    for (let i = 0; i < chunks.length - 1; i++) {
      const lastWord = chunks[i].split(' ').pop()!;
      expect(chunks[i + 1]).toContain(lastWord);
    }
    // Coverage: starts at the beginning, ends at the end.
    expect(chunks[0].startsWith('word0')).toBe(true);
    expect(chunks[chunks.length - 1].endsWith('word199')).toBe(true);
  });

  it('never cuts a word in half (whitespace-snapped boundaries)', () => {
    const text = 'alpha '.repeat(400).trim();
    for (const c of chunkText(text, 50, 10)) {
      expect(c.trim()).toMatch(/^(alpha( alpha)*)$/);
    }
  });
});

function chunk(sourceId: string, score = 0.9): RetrievedChunk {
  return { id: `${sourceId}:0`, sourceType: 'hint_pair', sourceId, platform: null, content: 'c', score };
}

describe('eval gate logic (pure)', () => {
  const cases: EvalCase[] = [
    { query: 'q1', expectSourceId: 'a' },
    { query: 'q2', expectSourceId: 'b' },
    { query: 'q3', expectSourceId: 'c' },
    { query: 'q4', expectSourceId: 'd' },
    { query: 'q5', expectSourceId: 'e' },
  ];

  it('counts a hit when the expected sourceId is inside top-k', async () => {
    const report = await evaluateRetrieval(
      cases,
      async (q) => [chunk(`z${q}`), chunk({ q1: 'a', q2: 'x', q3: 'y', q4: 'w', q5: 'v' }[q] ?? 'miss')],
      2,
      0.8,
    );
    expect(report.hits).toBe(1);
    expect(report.rate).toBeCloseTo(0.2);
    expect(report.passed).toBe(false);
  });

  it('passes when rate meets the threshold exactly', async () => {
    const report = await evaluateRetrieval(
      cases,
      async (q) => [chunk({ q1: 'a', q2: 'b', q3: 'c', q4: 'd', q5: 'f' }[q] ?? 'miss')],
      1,
      0.8,
    );
    expect(report.hits).toBe(4);
    expect(report.rate).toBeCloseTo(0.8);
    expect(report.passed).toBe(true);
  });

  it('respects k — expected chunk below rank k counts as a miss', async () => {
    const report = await evaluateRetrieval([cases[0]], async () => [chunk('noise1'), chunk('a')], 1, 0.8);
    expect(report.results[0].hit).toBe(false);
  });

  it('summarize fails on an empty result set', () => {
    const report = summarize([], 5, 0.8);
    expect(report.total).toBe(0);
    expect(report.rate).toBe(0);
    expect(report.passed).toBe(false);
  });
});
