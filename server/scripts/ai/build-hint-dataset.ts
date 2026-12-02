import path from 'path';
import fs from 'fs';

/*
 * Hint-style SFT dataset builder for the future QLoRA fine-tune
 * (docs/OWN_LLM_PLAN.md Phase 2). Emits JSONL {prompt, completion} rows.
 *
 * Today's completions are TEMPLATE scaffolds derived from each problem's
 * topics/difficulty — they anchor format and tone only. Real hint pairs replace
 * them later from usage logs (contestant question -> delivered hint).
 * Completions deliberately never contain solution code (leak guard, Phase 5).
 *
 * Reads via adminPrisma: problems is RLS-protected and a dataset build is a
 * system-level scan across ALL users.
 *
 * Usage: npm run ai:build-hints [-- --out datasets/hints.jsonl]
 */

interface ProblemRow {
  id: string;
  platform: string;
  slug: string;
  title: string;
  difficulty: string | null;
  topics: string[];
}

const LEVELS = ['beginner', 'intermediate', 'advanced'] as const;

function difficultyWord(d: string | null): string {
  return d ? d.toLowerCase() : 'unknown difficulty';
}

/** Template scaffold — no solution code ever enters the dataset at this stage. */
function completionFor(p: ProblemRow, level: string): string {
  const topicLine = p.topics.length ? p.topics.join(', ') : 'the core data structures involved';
  if (level === 'beginner') {
    return (
      `Hint (beginner): Start by restating what the problem asks in one sentence. ` +
      `Work a tiny example by hand and watch which values you keep needing — that usually points at ${topicLine}. ` +
      `This one is rated ${difficultyWord(p.difficulty)}, so a straightforward pass should be enough before optimizing.`
    );
  }
  if (level === 'intermediate') {
    return (
      `Hint (intermediate): The intended route is ${topicLine}. ` +
      `Ask yourself what invariant must hold after each step, and what state you need to carry between iterations. ` +
      `If your current approach re-scans everything for every element, look for a way to reuse work.`
    );
  }
  return (
    `Hint (advanced): Think about the tightest bound achievable with ${topicLine}. ` +
    `Consider edge cases like empty input, single element, and all-equal values, and check whether a greedy choice or an exhaustive subproblem relation is safe here. ` +
    `Prove to yourself why the choice is optimal before coding.`
  );
}

function promptFor(p: ProblemRow, level: string): string {
  return (
    'You are Overlay\u2019s contest assistant. Give ONE tiered hint without revealing code.\n' +
    `Problem: ${p.title} (${p.platform}, ${difficultyWord(p.difficulty)})\n` +
    `Topics: ${p.topics.join(', ') || 'unspecified'}\n` +
    `Hint level: ${level}`
  );
}

(async () => {
  const outIdx = process.argv.indexOf('--out');
  const outArg = outIdx !== -1 ? process.argv[outIdx + 1] : undefined;
  // Default is repo-root-relative per docs/OWN_LLM_PLAN.md (datasets/ is gitignored):
  // scripts/ai -> scripts -> web-backend -> repo root.
  const outPath = outArg
    ? path.resolve(outArg)
    : path.resolve(__dirname, '..', '..', '..', 'datasets', 'hints.jsonl');

  const { adminPrisma } = await import('../../src/lib/prisma');
  const problems = (await adminPrisma.problem.findMany({
    select: { id: true, platform: true, slug: true, title: true, difficulty: true, topics: true },
    orderBy: { createdAt: 'asc' },
  })) as ProblemRow[];

  const lines: string[] = [];
  for (const p of problems) {
    for (const level of LEVELS) {
      lines.push(JSON.stringify({ prompt: promptFor(p, level), completion: completionFor(p, level) }));
    }
  }

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, lines.length ? lines.join('\n') + '\n' : '');
  console.log(`problems: ${problems.length}`);
  console.log(`pairs written: ${lines.length} (${LEVELS.length} levels each)`);
  console.log(`output: ${outPath}`);
  process.exit(0);
})().catch((err) => {
  console.error('build-hint-dataset failed:', err);
  process.exit(1);
});
