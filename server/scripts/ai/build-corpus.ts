import { chunkText, AiRagService } from '../../src/services/ai-rag/ai-rag.service';

/*
 * Build the RAG corpus from the problems table (docs/OWN_LLM_PLAN.md Phase 4).
 * Statements come from metadata.questionMarkdown (captured by the extension),
 * accepted solutions from metadata.code. Idempotent: each source is deleted and
 * re-upserted, so rerunning after a re-chunk never leaves stale rows.
 *
 * Reads go through adminPrisma: problems is RLS-protected (owner_isolation) and
 * a corpus build is a system-level scan across ALL users.
 *
 * Usage: npm run ai:build-corpus [-- --dry-run] [-- --include-solutions]
 */

interface ProblemRow {
  id: string;
  platform: string;
  slug: string;
  title: string;
  difficulty: string | null;
  topics: string[];
  metadata: Record<string, unknown> | null;
}

const args = new Set(process.argv.slice(2));
const dryRun = args.has('--dry-run');
const includeSolutions = args.has('--include-solutions');

function statementText(p: ProblemRow): string {
  const md = typeof p.metadata?.questionMarkdown === 'string' ? p.metadata.questionMarkdown : '';
  return [p.title, p.difficulty ? `Difficulty: ${p.difficulty}` : '', p.topics.length ? `Topics: ${p.topics.join(', ')}` : '', md]
    .filter(Boolean)
    .join('\n');
}

(async () => {
  const { adminPrisma } = await import('../../src/lib/prisma');
  const problems = (await adminPrisma.problem.findMany({
    select: { id: true, platform: true, slug: true, title: true, difficulty: true, topics: true, metadata: true },
    orderBy: { createdAt: 'asc' },
  })) as ProblemRow[];

  let statements = 0;
  let solutions = 0;
  let chunks = 0;
  for (const p of problems) {
    const stmt = statementText(p);
    if (stmt.trim()) {
      const parts = chunkText(stmt);
      if (parts.length) {
        chunks += parts.length;
        statements++;
        if (!dryRun) {
          await AiRagService.ingestSource({ sourceType: 'problem_statement', sourceId: p.id, platform: p.platform, texts: parts });
        }
      }
    }
    if (includeSolutions && typeof p.metadata?.code === 'string' && p.metadata.code.trim()) {
      const parts = chunkText(p.metadata.code);
      if (parts.length) {
        chunks += parts.length;
        solutions++;
        if (!dryRun) {
          await AiRagService.ingestSource({ sourceType: 'solution', sourceId: p.id, platform: p.platform, texts: parts });
        }
      }
    }
  }

  console.log(`problems scanned:     ${problems.length}`);
  console.log(`statement sources:    ${statements}`);
  console.log(`solution sources:     ${solutions}${includeSolutions ? '' : ' (--include-solutions off)'}`);
  console.log(`chunks ${dryRun ? '(dry-run) ' : ''}ingested: ${chunks}`);
  if (dryRun) console.log('dry-run — nothing written.');
  process.exit(0);
})().catch((err) => {
  console.error('build-corpus failed:', err);
  process.exit(1);
});
