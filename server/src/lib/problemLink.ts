// Paste-a-link problem parsing. Detects the platform from a problem URL and
// derives a human title from the slug. The full statement fetch is a later
// phase (see docs/CONTEST_LIVE_AI_ROADMAP.md); this only covers Phase-1 parsing.

export type PlatformCode = 'cv' | 'lc' | 'cf' | 'cc' | 'hr';
export type Difficulty = 'easy' | 'med' | 'hard';

export interface ParsedProblem {
  title: string;
  platform: PlatformCode;
  url: string;
  difficulty: Difficulty;
}

/** Map a problem URL to a platform code, defaulting to "cv" (mixed/unknown). */
export function detectPlatform(url: string): PlatformCode {
  if (/leetcode\.com/i.test(url)) return 'lc';
  if (/codeforces\.com/i.test(url)) return 'cf';
  if (/codechef\.com/i.test(url)) return 'cc';
  if (/hackerrank\.com/i.test(url)) return 'hr';
  return 'cv';
}

const JUNK_SEGMENTS = new Set([
  'description', 'submissions', 'solutions', 'solution', 'discussion', 'editorial', 'problem', 'problems', 'challenges',
]);

/** Best-effort title: the slug after problems/challenges, else the last non-suffix segment. */
export function titleFromUrl(url: string): string {
  const segs = url.split('?')[0].split('#')[0].replace(/\/+$/, '').split('/').filter(Boolean);
  const pIdx = segs.findIndex((s) => /^(problems|challenges)$/i.test(s));
  let slug = pIdx >= 0 && segs[pIdx + 1] ? segs[pIdx + 1] : '';
  if (!slug) {
    for (let i = segs.length - 1; i >= 0; i--) {
      if (!JUNK_SEGMENTS.has(segs[i].toLowerCase())) { slug = segs[i]; break; }
    }
  }
  const title = (slug || 'problem').replace(/[-_]/g, ' ').trim().replace(/\b\w/g, (c) => c.toUpperCase());
  return title || 'Problem';
}

/** True when the string looks like a URL we can parse (has a domain-ish part). */
export function looksLikeUrl(url: string): boolean {
  return /\.[a-z]{2,}/i.test(url);
}

/**
 * Parse a pasted problem link into a storable problem. `difficulty` defaults to
 * "med" — the statement fetcher will refine it once implemented.
 */
export function parseProblemLink(url: string): ParsedProblem {
  const trimmed = url.trim();
  return {
    title: titleFromUrl(trimmed),
    platform: detectPlatform(trimmed),
    url: trimmed,
    difficulty: 'med',
  };
}
