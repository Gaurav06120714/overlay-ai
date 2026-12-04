import axios from 'axios';
import { env } from '../config/env';
import logger from '../lib/logger';
import { AiRagService } from './ai-rag/ai-rag.service';
import { chainComplete } from '../lib/aiChain';

/*
 * CodeContest AI assistant — powered by OUR OWN self-hosted LLM.
 * One interface — hint() / analyze() / classifyMessage() — talking to an
 * OpenAI-compatible endpoint (Ollama in dev → vLLM in prod, e.g. qwen2.5-coder).
 * No third-party API keys: everything runs on our own model server.
 * See docs/CONTEST_LIVE_AI_ROADMAP.md (Phase 8).
 *
 * Guardrails live in the prompts here, not at the call sites:
 *   - during a live contest → hints only, never full solutions
 *   - classifyMessage() blocks full-code chat messages (anti-cheat Phase 7.2)
 */

export type HintLevel = 'beginner' | 'intermediate' | 'advanced';

export interface AiProblem {
  title: string;
  difficulty?: string;
  statementHtml?: string | null;
  tags?: string[];
}

export interface ClassifyResult {
  blocked: boolean;
  reason?: string;
}

/** A user's solving profile, used to recommend what to practice next. */
export interface RecommendProfile {
  totalSolved: number;
  easy?: number;
  medium?: number;
  hard?: number;
  platforms: string[];
  recentTitles?: string[];
}

/** A backend that turns a (system, user) prompt into a text completion. */
interface AiProvider {
  complete(system: string, user: string, maxTokens: number): Promise<string>;
}

// ── Our own model server (Ollama / vLLM — OpenAI-compatible chat API) ──
class SelfHostedProvider implements AiProvider {
  async complete(system: string, user: string, maxTokens: number): Promise<string> {
    const res = await axios.post(
      `${env.AI_BASE_URL.replace(/\/+$/, '')}/chat/completions`,
      {
        model: env.AI_MODEL,
        max_tokens: maxTokens,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
      },
      {
        timeout: 30000,
        // Bearer auth for hosted OpenAI-compatible providers (OpenRouter); omitted for self-hosted.
        headers: env.AI_API_KEY ? { Authorization: `Bearer ${env.AI_API_KEY}` } : undefined,
      },
    );
    return (res.data?.choices?.[0]?.message?.content || '').trim();
  }
}

// ── Mock — no LLM. Keyless heuristic stub so the feature works before the
//    model server is up (and in CI). ──
class MockProvider implements AiProvider {
  async complete(_system: string, user: string): Promise<string> {
    return `**(mock AI — start the model server and set AI_PROVIDER=ollama|vllm)**\n\n${user.slice(0, 240)}`;
  }
}

// ── Free hosted APIs (Groq, Gemini, OpenRouter, …) tried in turn: see lib/aiChain.ts ──
class FreeChainProvider implements AiProvider {
  async complete(system: string, user: string, maxTokens: number): Promise<string> {
    const { text, by } = await chainComplete([{ role: 'system', content: system }, { role: 'user', content: user }], { maxTokens, meta: { feature: 'coach' } });
    logger.debug({ by }, 'AI answered');
    return text;
  }
}

function selectProvider(): AiProvider {
  if (env.AI_PROVIDER === 'free') return new FreeChainProvider();
  return env.AI_PROVIDER === 'mock' ? new MockProvider() : new SelfHostedProvider();
}

const provider = selectProvider();
const usingModel = env.AI_PROVIDER !== 'mock';

const HINT_GUARDRAIL =
  'You are Overlay\'s coding assistant helping during a LIVE contest. ' +
  'Give a single concise HINT that nudges the solver toward the idea — never a ' +
  'full or partial code solution, never pseudocode that could be pasted in. ' +
  'Adjust depth to the requested level. Do not reveal the answer.';

// Four escalating hint levels (Phase 9). Each is progressively more specific but
// still never yields code/pseudocode that could be pasted in.
export type HintTier = 1 | 2 | 3 | 4;
const LEVEL_GUARDRAILS: Record<HintTier, string> = {
  1: HINT_GUARDRAIL + ' LEVEL 1 (conceptual): only restate the core idea/observation to notice. Very high level.',
  2: HINT_GUARDRAIL + ' LEVEL 2 (approach): suggest a general strategy or how to decompose the problem, no specific algorithm names required.',
  3: HINT_GUARDRAIL + ' LEVEL 3 (algorithm): name the algorithm or data structure that fits and why — still NO code or step-by-step pseudocode.',
  4: HINT_GUARDRAIL + ' LEVEL 4 (debugging): given the solver\'s code, point out the category of bug or the case they likely miss — never rewrite their code.',
};

const ANALYSIS_GUARDRAIL =
  'You are Overlay\'s coding assistant reviewing a problem AFTER the contest ended. ' +
  'Full solutions, complexity analysis, and "why you got it wrong" are allowed. Be clear and concise.';

const CLASSIFY_GUARDRAIL =
  'You are an integrity classifier for a live coding contest chat. Decide if a ' +
  'message shares a full or near-complete CODE SOLUTION (not just a hint or idea). ' +
  'Reply with exactly "BLOCK" if it shares solution code, otherwise "ALLOW". Reply with one word only.';

const EXPLAIN_GUARDRAIL =
  "You are Overlay's code reviewer. The user has ALREADY solved this problem — this is " +
  'THEIR OWN accepted code, reviewed after the fact, so a full explanation is fine. ' +
  "Walk through what their solution does (the key steps/idea), state its time and space " +
  'complexity, and suggest ONE concrete improvement or note if it is already optimal. ' +
  'Be concise and concrete. Do not rewrite the whole solution.';

const RECOMMEND_GUARDRAIL =
  "You are Overlay's practice coach. Given a user's solving profile across " +
  'competitive-programming platforms, recommend what to work on NEXT. Suggest 3 concrete ' +
  'topics or problem types, each with a one-line reason tied to their profile, and a ' +
  'difficulty to target. Strengthen weak areas and progress difficulty sensibly. ' +
  'Be concise and encouraging. Never invent specific problem names you are unsure exist. ' +
  'Format exactly as a numbered Markdown list of 3 lines, each like ' +
  '"1. **Topic** (target: Medium): one-sentence reason", then one short closing sentence. No emoji, headings or tables.';

const TAGS_GUARDRAIL =
  'You tag competitive-programming problems by topic. Given a problem (title, statement, ' +
  'maybe code), reply with 2 to 4 canonical topic tags, comma-separated, no prose and no ' +
  'difficulty — e.g. "Dynamic Programming, Graphs, BFS". Use standard names.';

// Canonical topic → keyword patterns, for the keyless heuristic tagger (mock mode
// and as a fast pre-pass). Order roughly reflects specificity.
const TOPIC_KEYWORDS: Array<[string, RegExp]> = [
  ['Dynamic Programming', /\b(dynamic programming|\bdp\b|subsequence|knapsack|memoiz|optimal substructure)\b/i],
  ['Graphs', /\b(graph|adjacen|vertex|vertices|edges?|node[s]? and edge)\b/i],
  ['BFS', /\b(bfs|breadth[- ]first|shortest path in an unweighted)\b/i],
  ['DFS', /\b(dfs|depth[- ]first|connected component|island)\b/i],
  ['Binary Search', /\b(binary search|lower bound|upper bound|search a sorted)\b/i],
  ['Two Pointers', /\b(two pointer|left and right pointer)\b/i],
  ['Sliding Window', /\b(sliding window|substring of length|contiguous subarray)\b/i],
  ['Hash Table', /\b(hash|hashmap|hash map|dictionary|frequency count|seen before)\b/i],
  ['Stack', /\b(stack|parenthes|monotonic stack|valid brackets?)\b/i],
  ['Queue', /\b(queue|deque|fifo)\b/i],
  ['Linked List', /\b(linked list|listnode|next pointer)\b/i],
  ['Tree', /\b(binary tree|\btree\b|treenode|subtree|leaf node|traversal)\b/i],
  ['Heap', /\b(heap|priority queue|k largest|k smallest|kth largest)\b/i],
  ['Trie', /\b(trie|prefix tree)\b/i],
  ['Greedy', /\b(greedy|locally optimal|minimum number of|maximum number of)\b/i],
  ['Backtracking', /\b(backtrack|permutation|combination|generate all|n[- ]queens)\b/i],
  ['Bit Manipulation', /\b(bit|xor|bitwise|binary representation|set bit)\b/i],
  ['Sorting', /\b(sort|sorted order|ascending|descending)\b/i],
  ['Math', /\b(prime|gcd|modulo|factorial|combinatoric|arithmetic|geometry)\b/i],
  ['Strings', /\b(string|substring|palindrom|anagram|character)\b/i],
  ['Arrays', /\b(array|subarray|matrix|grid|elements)\b/i],
];

function heuristicTags(p: AiProblem): string[] {
  const hay = `${p.title} ${(p.statementHtml || '').replace(/<[^>]+>/g, ' ')} ${(p.tags || []).join(' ')}`;
  const out: string[] = [];
  for (const [topic, re] of TOPIC_KEYWORDS) {
    if (re.test(hay)) out.push(topic);
    if (out.length >= 4) break;
  }
  return out;
}

function parseTags(raw: string): string[] {
  return raw
    .replace(/^[^A-Za-z]*/, '')
    .split(/[,\n]/)
    .map((t) => t.trim())
    .filter((t) => t.length > 1 && t.length <= 30)
    .slice(0, 4);
}

/**
 * Keyless heuristic recommendation from the difficulty mix — used when the model
 * server is off (mock) so the feature is genuinely useful before/without an LLM.
 */
function heuristicRecommend(p: RecommendProfile): string {
  const total = p.totalSolved || 0;
  const easy = p.easy || 0;
  const medium = p.medium || 0;
  const hard = p.hard || 0;
  const platforms = p.platforms.length ? p.platforms.join(', ') : 'your connected platforms';

  if (total < 15) {
    return (
      `**You're just getting started (${total} solved).** Build fundamentals first:\n\n` +
      `- **Arrays & strings (Easy)** — the base for almost everything.\n` +
      `- **Hash maps (Easy→Medium)** — turn O(n²) scans into O(n).\n` +
      `- **Two pointers / sliding window (Easy)** — a huge share of interview problems.\n\n` +
      `Aim for a steady streak on ${platforms} before pushing difficulty.`
    );
  }

  const hardRatio = hard / total;
  const mediumRatio = medium / total;
  if (hardRatio < 0.1) {
    return (
      `**Solid base (${total} solved: ${easy}E / ${medium}M / ${hard}H).** Time to level up:\n\n` +
      `- **Target Hard problems** — only ${(hardRatio * 100).toFixed(0)}% of yours are Hard; that's where growth is.\n` +
      `- **Graphs (BFS/DFS, Dijkstra)** and **Dynamic Programming** — the usual Hard gatekeepers.\n` +
      `- **Segment trees / binary search on the answer** — recurring in higher-rated rounds.\n\n` +
      `Do 1 Hard for every 2 Mediums on ${platforms}.`
    );
  }
  if (mediumRatio < 0.35) {
    return (
      `**Good momentum (${total} solved).** Shift the mix toward Medium:\n\n` +
      `- **Binary search & greedy (Medium)** — bridge from Easy patterns.\n` +
      `- **Trees & recursion (Medium)** — foundation for later DP.\n` +
      `- **Stacks/queues (Medium)** — monotonic-stack problems especially.\n\n` +
      `Keep the ratio moving toward more Mediums on ${platforms}.`
    );
  }
  return (
    `**Strong, balanced profile (${total} solved: ${easy}E / ${medium}M / ${hard}H).** Sharpen the edges:\n\n` +
    `- **Advanced DP** (bitmask, digit, tree DP) — the highest-leverage topic now.\n` +
    `- **Graph theory** (SCC, flows, LCA) — common in the hardest rounds.\n` +
    `- **Contest cadence** — enter timed rounds on ${platforms} to build speed under pressure.`
  );
}

function problemContext(p: AiProblem): string {
  const statement = p.statementHtml ? `\nStatement: ${p.statementHtml.replace(/<[^>]+>/g, ' ').slice(0, 1500)}` : '';
  return `Problem: ${p.title}${p.difficulty ? ` (${p.difficulty})` : ''}${p.tags?.length ? `\nTags: ${p.tags.join(', ')}` : ''}${statement}`;
}

/**
 * RAG grounding (docs/OWN_LLM_PLAN.md Phase 4). Retrieve the top-k corpus chunks
 * most similar to the problem and return them as a prompt block to inject.
 * Only runs against a real model (mock ignores context) and always fails open:
 * an empty corpus, an unmigrated table, or a retrieval error yields '' so the
 * AI call proceeds ungrounded rather than erroring.
 */
async function ragContext(p: AiProblem, extra = ''): Promise<string> {
  if (!usingModel) return '';
  try {
    const query = `${p.title}\n${(p.statementHtml || '').replace(/<[^>]+>/g, ' ')}\n${extra}`.slice(0, 2000);
    const chunks = await AiRagService.retrieve(query);
    if (!chunks.length) return '';
    const body = chunks.map((c, i) => `[${i + 1}] ${c.content}`).join('\n\n').slice(0, 3000);
    return `\n\nReference material (retrieved from Overlay's own corpus; use only if relevant, do not quote verbatim):\n${body}`;
  } catch (err) {
    logger.warn({ err }, 'RAG retrieve failed — proceeding ungrounded');
    return '';
  }
}

// Heuristic used by the mock path and as a fast pre-filter before the LLM call.
function looksLikeCode(t: string): boolean {
  const codey = /(def\s|class\s|public\s|private\s|void\s|int\s|for\s*\(|while\s*\(|if\s*\(|=>|System\.out|cout\s*<<|printf|print\(|console\.log|return\s|#include|import\s|function\s)/;
  const braces = /[{};]/.test(t);
  const lines = t.split('\n');
  return (lines.length >= 3 && codey.test(t)) || (codey.test(t) && braces && t.length > 40) || /```/.test(t);
}

export class AiService {
  /** A 4-level contest hint (conceptual → debugging). Never yields code. */
  static async leveledHint(problem: AiProblem, level: HintTier, userCode?: string): Promise<string> {
    const guardrail = LEVEL_GUARDRAILS[level] ?? LEVEL_GUARDRAILS[1];
    const user =
      `${problemContext(problem)}\nRequested hint level: ${level}` +
      (userCode ? `\nThe solver's current code:\n${userCode.slice(0, 2000)}` : '') +
      (await ragContext(problem)) +
      '\nGive exactly one hint at that level.';
    try {
      return await provider.complete(guardrail, user, 400);
    } catch (err) {
      logger.warn({ err, level }, 'AI leveled hint failed');
      return 'Focus on the core operation and which data structure makes it cheap. (AI hint unavailable right now.)';
    }
  }

  /** A tiered hint for a live contest — never a full solution. */
  static async hint(problem: AiProblem, level: HintLevel, userCode?: string): Promise<string> {
    const user =
      `${problemContext(problem)}\nHint level: ${level}` +
      (userCode ? `\nThe solver's current code:\n${userCode.slice(0, 2000)}` : '') +
      (await ragContext(problem)) +
      '\nGive one hint at the requested level.';
    try {
      return await provider.complete(HINT_GUARDRAIL, user, 400);
    } catch (err) {
      logger.warn({ err }, 'AI hint failed');
      return 'Break the problem into its core operation and think about which data structure makes that operation cheap. (AI hint unavailable right now.)';
    }
  }

  /** Post-contest analysis — full solutions and explanations allowed. */
  static async analyze(problem: AiProblem, userCode?: string): Promise<string> {
    const user =
      `${problemContext(problem)}` +
      (userCode ? `\nThe solver's submission:\n${userCode.slice(0, 3000)}` : '') +
      (await ragContext(problem, userCode)) +
      '\nExplain the optimal approach, its complexity, and common mistakes.';
    try {
      return await provider.complete(ANALYSIS_GUARDRAIL, user, 1200);
    } catch (err) {
      logger.warn({ err }, 'AI analyze failed');
      return 'Analysis is unavailable right now — please try again.';
    }
  }

  /**
   * Tag a problem by topic. Uses the model when up; otherwise a keyless keyword
   * heuristic on the title + statement so it's useful without an LLM.
   */
  static async tagTopics(problem: AiProblem): Promise<{ topics: string[]; model: boolean }> {
    if (!usingModel) return { topics: heuristicTags(problem), model: false };
    const user =
      `${problemContext(problem)}\nReturn the topic tags.`;
    try {
      const raw = await provider.complete(TAGS_GUARDRAIL, user, 40);
      const topics = parseTags(raw);
      return topics.length ? { topics, model: true } : { topics: heuristicTags(problem), model: false };
    } catch (err) {
      logger.warn({ err }, 'AI tagTopics failed');
      return { topics: heuristicTags(problem), model: false };
    }
  }

  /**
   * Explain the user's OWN accepted solution — a step-by-step walkthrough with
   * complexity and one improvement. Needs the model server; returns model:false
   * with a clear note when it's off (there's no useful keyless explanation of code).
   */
  static async explain(problem: AiProblem, code: string): Promise<{ text: string; model: boolean }> {
    if (!code?.trim()) return { text: 'No solution code is stored for this problem yet.', model: false };
    if (!usingModel) {
      return {
        text:
          'Solution explanations use Overlay’s own model, which isn’t running yet. ' +
          'Once the model server is live (`AI_PROVIDER=ollama|vllm`), you’ll get a step-by-step ' +
          'walkthrough with complexity analysis here.',
        model: false,
      };
    }
    const user =
      `${problemContext(problem)}\nThe user's accepted solution:\n${code.slice(0, 4000)}\n` +
      (await ragContext(problem, code)) +
      '\nExplain their solution, its complexity, and one improvement.';
    try {
      const text = await provider.complete(EXPLAIN_GUARDRAIL, user, 900);
      return { text: text || 'Explanation unavailable right now.', model: true };
    } catch (err) {
      logger.warn({ err }, 'AI explain failed');
      return { text: 'Explanation is unavailable right now — please try again.', model: false };
    }
  }

  /**
   * "What should I solve next?" — a personalised practice recommendation from the
   * user's solving profile. Uses the LLM coach when available, otherwise a keyless
   * heuristic on the difficulty mix so the feature works before the model server is up.
   */
  static async recommend(profile: RecommendProfile): Promise<{ text: string; model: boolean }> {
    if (!usingModel) return { text: heuristicRecommend(profile), model: false };
    const user =
      `Solving profile:\n` +
      `- Total solved: ${profile.totalSolved}\n` +
      `- By difficulty: ${profile.easy ?? 0} easy, ${profile.medium ?? 0} medium, ${profile.hard ?? 0} hard\n` +
      `- Platforms: ${profile.platforms.join(', ') || 'none'}\n` +
      (profile.recentTitles?.length ? `- Recently solved: ${profile.recentTitles.slice(0, 8).join('; ')}\n` : '') +
      `\nRecommend what to practice next.`;
    try {
      const text = await provider.complete(RECOMMEND_GUARDRAIL, user, 500);
      return { text: text || heuristicRecommend(profile), model: true };
    } catch (err) {
      logger.warn({ err }, 'AI recommend failed');
      return { text: heuristicRecommend(profile), model: false };
    }
  }

  /**
   * Server-authoritative chat guard: block full-code messages during a live
   * contest. Uses a heuristic pre-filter, then our model for the ambiguous middle.
   */
  static async classifyMessage(text: string): Promise<ClassifyResult> {
    const trimmed = text.trim();
    if (!trimmed) return { blocked: false };
    // Obvious code (fenced block or many code-like lines) → block without an LLM call.
    if (looksLikeCode(trimmed)) {
      return { blocked: true, reason: 'Full code is blocked during a live contest.' };
    }
    // Short, non-codey messages pass without spending a call.
    if (trimmed.length < 40) return { blocked: false };
    if (!usingModel) return { blocked: false };
    try {
      const verdict = (await provider.complete(CLASSIFY_GUARDRAIL, trimmed, 5)).toUpperCase();
      return verdict.startsWith('BLOCK')
        ? { blocked: true, reason: 'Full code is blocked during a live contest.' }
        : { blocked: false };
    } catch (err) {
      logger.warn({ err }, 'AI classify failed');
      return { blocked: false }; // fail open — don't block chat if the classifier is down
    }
  }
}
