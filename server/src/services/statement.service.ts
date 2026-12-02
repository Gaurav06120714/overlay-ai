import axios from 'axios';
import sanitizeHtml from 'sanitize-html';
import { redis } from '../lib/redis';
import logger from '../lib/logger';
import type { PlatformCode, Difficulty } from '../lib/problemLink';

// Fetches a problem's full statement for the CodeContest in-app viewer.
// Phase-1: LeetCode via the public GraphQL `question` endpoint (the same source
// the browser extension uses). Other platforms degrade to null for now — the
// contest still stores the problem, just without a rich statement.
// See docs/CONTEST_LIVE_AI_ROADMAP.md (Phase 1).

const STATEMENT_TTL_SEC = 86400 * 7; // 7 days, matching the tag-cache convention

export interface FetchedStatement {
  statementHtml: string;
  difficulty?: Difficulty;
}

/**
 * Sanitizer for statements rendered via dangerouslySetInnerHTML (sanitize-html).
 * Conservative allowlist: structural/text markup, links (forced safe rel/target),
 * https-only images, and tables. Scripts/styles/iframes/event handlers/javascript:
 * URIs are removed by the library per this config.
 */
const SANITIZE_OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: [
    'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
    'p', 'br', 'hr',
    'ul', 'ol', 'li', 'blockquote', 'pre', 'code',
    'em', 'strong',
    'a', 'img',
    'table', 'thead', 'tbody', 'tr', 'th', 'td',
  ],
  allowedAttributes: {
    a: ['href', 'target', 'rel'],
    img: ['src', 'alt'],
  },
  allowedSchemes: ['http', 'https'],
  allowedSchemesByTag: { img: ['https'] },
  transformTags: {
    a: sanitizeHtml.simpleTransform('a', { rel: 'noopener noreferrer nofollow', target: '_blank' }),
  },
};

export function sanitizeStatement(html: string): string {
  return sanitizeHtml(html, SANITIZE_OPTIONS).trim();
}

function mapDifficulty(d?: string): Difficulty | undefined {
  if (!d) return undefined;
  const v = d.toLowerCase();
  if (v === 'easy') return 'easy';
  if (v === 'medium') return 'med';
  if (v === 'hard') return 'hard';
  return undefined;
}

/** Extract the LeetCode problem slug from a problem URL. */
function leetcodeSlug(url: string): string | null {
  const m = url.match(/leetcode\.com\/problems\/([a-z0-9-]+)/i);
  return m ? m[1] : null;
}

async function fetchLeetCode(url: string): Promise<FetchedStatement | null> {
  const slug = leetcodeSlug(url);
  if (!slug) return null;

  const cacheKey = `stmt_cache:lc:${slug}`;
  try {
    const cached = await redis.get(cacheKey);
    if (cached) return JSON.parse(cached) as FetchedStatement;
  } catch {
    // cache miss / redis down → fetch fresh
  }

  try {
    const query = `
      query questionData($titleSlug: String!) {
        question(titleSlug: $titleSlug) {
          title
          difficulty
          content
        }
      }
    `;
    const response = await axios.post(
      'https://leetcode.com/graphql',
      { query, variables: { titleSlug: slug } },
      { timeout: 8000, headers: { Referer: `https://leetcode.com/problems/${slug}/` } },
    );

    const q = response.data?.data?.question;
    if (!q?.content) return null;

    const result: FetchedStatement = {
      statementHtml: sanitizeStatement(q.content),
      difficulty: mapDifficulty(q.difficulty),
    };
    try {
      await redis.setex(cacheKey, STATEMENT_TTL_SEC, JSON.stringify(result));
    } catch {
      // non-fatal: statement is still returned without caching
    }
    return result;
  } catch (error) {
    logger.warn({ slug }, 'Failed to fetch LeetCode statement');
    return null;
  }
}

// ——— Codeforces ———

/** Extract contestId + problem index from a CF URL (e.g. /contest/1800/problem/A or /problemset/problem/1800/A). */
function cfParts(url: string): { contestId: string; index: string } | null {
  const m = url.match(/codeforces\.com\/(?:contest|problemset\/problem)\/(\d+)\/(?:problem\/)?([A-Za-z]\d?)/i);
  return m ? { contestId: m[1], index: m[2] } : null;
}

async function fetchCodeforces(url: string): Promise<FetchedStatement | null> {
  const parts = cfParts(url);
  if (!parts) return null;

  const cacheKey = `stmt_cache:cf:${parts.contestId}_${parts.index}`;
  try {
    const cached = await redis.get(cacheKey);
    if (cached) return JSON.parse(cached) as FetchedStatement;
  } catch { /* cache miss */ }

  try {
    const pageUrl = `https://codeforces.com/contest/${parts.contestId}/problem/${parts.index}`;
    const response = await axios.get(pageUrl, { timeout: 8000 });
    const html: string = response.data;

    // Extract the .problem-statement div content
    const stmtMatch = html.match(/<div class="problem-statement">([\s\S]*?)<\/div>\s*<\/div>\s*<\/div>/i);
    if (!stmtMatch) return null;

    const result: FetchedStatement = {
      statementHtml: sanitizeStatement(stmtMatch[1]),
    };
    try {
      await redis.setex(cacheKey, STATEMENT_TTL_SEC, JSON.stringify(result));
    } catch { /* non-fatal */ }
    return result;
  } catch (error) {
    logger.warn({ contestId: parts.contestId, index: parts.index }, 'Failed to fetch Codeforces statement');
    return null;
  }
}

// ——— CodeChef ———

/** Extract problem code from a CodeChef URL (e.g. /problems/SUBARRAY). */
function ccProblemCode(url: string): string | null {
  const m = url.match(/codechef\.com\/(?:problems|submit)\/([A-Z0-9_]+)/i);
  return m ? m[1].toUpperCase() : null;
}

async function fetchCodeChef(url: string): Promise<FetchedStatement | null> {
  const code = ccProblemCode(url);
  if (!code) return null;

  const cacheKey = `stmt_cache:cc:${code}`;
  try {
    const cached = await redis.get(cacheKey);
    if (cached) return JSON.parse(cached) as FetchedStatement;
  } catch { /* cache miss */ }

  try {
    // CodeChef public API for PRACTICE problems
    const apiUrl = `https://www.codechef.com/api/contests/PRACTICE/problems/${code}`;
    const response = await axios.get(apiUrl, {
      timeout: 8000,
      headers: { 'User-Agent': 'Overlay/1.0' },
    });

    const body = response.data;
    const statement = body?.problemComponents?.statement;
    if (!statement) return null;

    const diffStr = body?.difficultyRating;
    let difficulty: Difficulty | undefined;
    if (diffStr) {
      const rating = parseInt(diffStr, 10);
      if (rating <= 1200) difficulty = 'easy';
      else if (rating <= 1800) difficulty = 'med';
      else difficulty = 'hard';
    }

    const result: FetchedStatement = {
      statementHtml: sanitizeStatement(statement),
      difficulty,
    };
    try {
      await redis.setex(cacheKey, STATEMENT_TTL_SEC, JSON.stringify(result));
    } catch { /* non-fatal */ }
    return result;
  } catch (error) {
    logger.warn({ code }, 'Failed to fetch CodeChef statement');
    return null;
  }
}

// ——— HackerRank ———

/** Extract challenge slug from a HackerRank URL (e.g. /challenges/two-sum). */
function hrSlug(url: string): string | null {
  const m = url.match(/hackerrank\.com\/challenges\/([a-z0-9-]+)/i);
  return m ? m[1] : null;
}

async function fetchHackerRank(url: string): Promise<FetchedStatement | null> {
  const slug = hrSlug(url);
  if (!slug) return null;

  const cacheKey = `stmt_cache:hr:${slug}`;
  try {
    const cached = await redis.get(cacheKey);
    if (cached) return JSON.parse(cached) as FetchedStatement;
  } catch { /* cache miss */ }

  try {
    const apiUrl = `https://www.hackerrank.com/rest/contests/master/challenges/${slug}`;
    const response = await axios.get(apiUrl, {
      timeout: 8000,
      headers: { 'User-Agent': 'Overlay/1.0' },
    });

    const model = response.data?.model;
    const bodyHtml = model?.body_html;
    if (!bodyHtml) return null;

    const diffStr = model?.difficulty_name;
    const difficulty = mapDifficulty(diffStr);

    const result: FetchedStatement = {
      statementHtml: sanitizeStatement(bodyHtml),
      difficulty,
    };
    try {
      await redis.setex(cacheKey, STATEMENT_TTL_SEC, JSON.stringify(result));
    } catch { /* non-fatal */ }
    return result;
  } catch (error) {
    logger.warn({ slug }, 'Failed to fetch HackerRank statement');
    return null;
  }
}

export class StatementService {
  /**
   * Fetch a sanitized statement for a problem URL, or null when unsupported /
   * unavailable. Never throws — callers treat null as "no statement yet".
   */
  static async fetch(platform: PlatformCode, url?: string | null): Promise<FetchedStatement | null> {
    if (!url) return null;
    if (platform === 'lc' || /leetcode\.com/i.test(url)) return fetchLeetCode(url);
    if (platform === 'cf' || /codeforces\.com/i.test(url)) return fetchCodeforces(url);
    if (platform === 'cc' || /codechef\.com/i.test(url)) return fetchCodeChef(url);
    if (platform === 'hr' || /hackerrank\.com/i.test(url)) return fetchHackerRank(url);
    return null;
  }
}

