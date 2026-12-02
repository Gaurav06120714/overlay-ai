import { RetrievedChunk } from './ai-rag.service';

/*
 * Pure retrieval-eval gate (docs/OWN_LLM_PLAN.md Phase 4/5) — no DB, no IO.
 * The eval:rag script feeds golden cases + a retrieval runner into these
 * functions; tests exercise the logic without Postgres.
 */

export interface EvalCase {
  query: string;
  /** sourceId whose chunk MUST appear in the top-k results for this query. */
  expectSourceId: string;
}

export interface CaseResult {
  query: string;
  expectSourceId: string;
  hit: boolean;
  topScore: number | null;
}

export interface EvalReport {
  results: CaseResult[];
  total: number;
  hits: number;
  rate: number; // hit-rate@k in [0, 1]
  passed: boolean;
  k: number;
  minHitRate: number;
}

export async function evaluateRetrieval(
  cases: EvalCase[],
  retrieve: (query: string, k: number) => Promise<RetrievedChunk[]>,
  k: number,
  minHitRate: number,
): Promise<EvalReport> {
  const results: CaseResult[] = [];
  for (const c of cases) {
    // Enforce top-k here too — runners may return more than k rows.
    const chunks = (await retrieve(c.query, k)).slice(0, k);
    const hit = chunks.some((r) => r.sourceId === c.expectSourceId);
    results.push({ query: c.query, expectSourceId: c.expectSourceId, hit, topScore: chunks[0]?.score ?? null });
  }
  return summarize(results, k, minHitRate);
}

export function summarize(results: CaseResult[], k: number, minHitRate: number): EvalReport {
  const total = results.length;
  const hits = results.filter((r) => r.hit).length;
  return {
    results,
    total,
    hits,
    rate: total ? hits / total : 0,
    passed: total > 0 && hits / total >= minHitRate,
    k,
    minHitRate,
  };
}
