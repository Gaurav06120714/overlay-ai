import path from 'path';
import fs from 'fs';
import { env } from '../../src/config/env';
import { AiRagService } from '../../src/services/ai-rag/ai-rag.service';
import { evaluateRetrieval, EvalCase } from '../../src/services/ai-rag/eval';

/*
 * Retrieval eval gate (docs/OWN_LLM_PLAN.md Phase 4/5) — the CI check for RAG.
 * Ingests the golden corpus (fixtures/rag-golden.json, self-contained so the
 * gate never depends on user data), then measures hit-rate@k over golden
 * queries. Exits 1 below EVAL_MIN_HIT_RATE (default 0.8).
 *
 * Usage: npm run eval:rag
 */

interface GoldenFixture {
  comment?: string;
  corpus: Array<{ sourceId: string; platform?: string; texts: string[] }>;
  cases: EvalCase[];
}

(async () => {
  const fixturePath = path.resolve(__dirname, 'fixtures', 'rag-golden.json');
  const golden = JSON.parse(fs.readFileSync(fixturePath, 'utf8')) as GoldenFixture;
  const k = env.AI_RAG_TOP_K;
  const minHitRate = env.EVAL_MIN_HIT_RATE;

  console.log(`seeding golden corpus (${golden.corpus.length} sources, mock-safe fixtures)...`);
  for (const src of golden.corpus) {
    await AiRagService.ingestSource({
      sourceType: 'hint_pair',
      sourceId: src.sourceId,
      platform: src.platform ?? null,
      texts: src.texts,
    });
  }

  const report = await evaluateRetrieval(golden.cases, (q, kk) => AiRagService.retrieve(q, kk), k, minHitRate);

  console.log(`\nretrieval hit-rate@${report.k}: ${report.hits}/${report.total} = ${report.rate.toFixed(2)} (min ${minHitRate})`);
  const failed = report.results.filter((r) => !r.hit);
  for (const r of failed) {
    console.log(`  MISS: "${r.query}" — expected ${r.expectSourceId}`);
  }
  if (!report.passed) {
    console.error('EVAL FAILED — hit-rate below threshold.');
    process.exit(1);
  }
  console.log('EVAL PASSED');
  process.exit(0);
})().catch((err) => {
  console.error('eval-rag failed:', err);
  process.exit(1);
});
