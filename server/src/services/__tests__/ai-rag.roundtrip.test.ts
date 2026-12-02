import net from 'net';
import { describe, it, expect, afterAll } from 'vitest';
import type { PrismaClient } from '@prisma/client';

/*
 * Insert/search round-trip for the RAG service against LOCAL Postgres.
 * Skips cleanly when the database is unreachable (e.g. CI) — pure-logic
 * coverage lives in ai-rag.embeddings.test.ts / ai-rag.eval.test.ts.
 *
 * Set TEST_DATABASE_URL to target a non-default local DB.
 */
const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL || 'postgresql://overlay:overlay@localhost:5432/overlay';

interface SkipCtx {
  skip: (condition: boolean, note?: string) => void;
}

function tcpReachable(host = 'localhost', port = 5432): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port });
    socket.setTimeout(1000);
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('timeout', () => {
      socket.destroy();
      resolve(false);
    });
    socket.once('error', () => resolve(false));
  });
}

// Lazy one-shot bootstrap: probe TCP, point the service's Prisma client at the
// real DB BEFORE importing it (dotenv/vitest defaults must not win).
let boot: { ready: boolean; svc?: typeof import('../ai-rag/ai-rag.service'); prisma?: PrismaClient } | null = null;

async function ensureBoot() {
  if (boot) return boot;
  const up = await tcpReachable();
  if (!up) return (boot = { ready: false });
  process.env.DATABASE_URL = TEST_DATABASE_URL;
  boot = {
    ready: true,
    svc: await import('../ai-rag/ai-rag.service'),
    prisma: (await import('../../lib/prisma')).default,
  };
  return boot;
}

const SRC_A = 'roundtrip:graphs-bfs';
const SRC_B = 'roundtrip:dp-knapsack';

afterAll(async () => {
  if (!boot?.ready || !boot.svc) return;
  await boot.svc.AiRagService.deleteSource('problem_statement', SRC_A);
  await boot.svc.AiRagService.deleteSource('problem_statement', SRC_B);
});

describe('AiRagService round-trip (local Postgres)', () => {
  it('inserts embeddings and retrieves the right chunk by cosine similarity', async (ctx: SkipCtx) => {
    const state0 = await ensureBoot();
    ctx.skip(!state0.ready, 'local Postgres unreachable');
    const { AiRagService } = state0.svc!;
    await AiRagService.ingestSource({
      sourceType: 'problem_statement',
      sourceId: SRC_A,
      platform: 'leetcode',
      texts: [
        'Breadth first search explores an unweighted graph level by level using a queue of neighbors.',
        'Depth first search recurses through each subtree computing heights bottom-up.',
      ],
    });
    await AiRagService.ingestSource({
      sourceType: 'problem_statement',
      sourceId: SRC_B,
      platform: null,
      texts: ['Dynamic programming knapsack fills a memoization table over item weights and capacity.'],
    });

    const hits = await AiRagService.retrieve('shortest path in an unweighted graph using a queue of neighbors', 2);
    expect(hits.length).toBeGreaterThanOrEqual(1);
    expect(hits[0].sourceId).toBe(SRC_A);
    expect(hits[0].platform).toBe('leetcode');
    expect(hits[0].score).toBeLessThanOrEqual(1.0000001);
    expect(hits[0].score).toBeGreaterThan(0);
    expect(hits[0].score).toBeGreaterThanOrEqual(hits[hits.length - 1].score);
  });

  it('is idempotent — re-ingesting replaces prior chunks of the same source', async (ctx: SkipCtx) => {
    const state = await ensureBoot();
    ctx.skip(!state.ready, 'local Postgres unreachable');
    const { AiRagService } = state.svc!;
    await AiRagService.ingestSource({
      sourceType: 'problem_statement',
      sourceId: SRC_A,
      platform: 'leetcode',
      texts: ['Only one chunk now: breadth first search queue.'],
    });
    const [{ n }] = await state.prisma!.$queryRaw<[{ n: number }]>`
      SELECT count(*)::int AS n FROM ai_knowledge_chunks WHERE "sourceId" = ${SRC_A}
    `;
    expect(n).toBe(1);

    // Deleting all texts for a source removes it entirely.
    await AiRagService.ingestSource({ sourceType: 'problem_statement', sourceId: SRC_A, texts: [] });
    const [{ n: after }] = await state.prisma!.$queryRaw<[{ n: number }]>`
      SELECT count(*)::int AS n FROM ai_knowledge_chunks WHERE "sourceId" = ${SRC_A}
    `;
    expect(after).toBe(0);
  });

  it('returns [] for an empty query', async (ctx: SkipCtx) => {
    const state = await ensureBoot();
    ctx.skip(!state.ready, 'local Postgres unreachable');
    await expect(state.svc!.AiRagService.retrieve('   ', 5)).resolves.toEqual([]);
  });
});
