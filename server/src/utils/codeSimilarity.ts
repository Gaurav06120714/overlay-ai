import { createHash } from 'crypto';

/**
 * Code-similarity primitives for the contest/arena anti-cheat (roadmap Phase 7).
 *
 * Pipeline: raw source → token stream (comments stripped, strings collapsed,
 * case/whitespace-insensitive) → k-shingles → Jaccard similarity. A cheap
 * length-ratio gate skips hopeless pairs before any shingling. All functions
 * are pure + deterministic so results are reproducible and unit-testable.
 */

export const SHINGLE_K = 5;
/** Pairs whose raw lengths differ by more than this ratio can't be near-dups. */
export const MIN_LENGTH_RATIO = 0.4;

/** Split source into a normalized token stream (comments out, strings → `str`). */
export function tokenizeCode(source: string): string[] {
  const tokens: string[] = [];
  let word = '';
  let i = 0;
  const n = source.length;
  const flush = () => {
    if (word) {
      tokens.push(word.toLowerCase());
      word = '';
    }
  };

  while (i < n) {
    const c = source[i];
    if (c === '#' || (c === '/' && source[i + 1] === '/')) {
      flush();
      while (i < n && source[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && source[i + 1] === '*') {
      flush();
      i += 2;
      while (i < n && !(source[i] === '*' && source[i + 1] === '/')) i++;
      i += 2;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') {
      flush();
      const quote = c;
      i++;
      while (i < n) {
        if (source[i] === '\\') { i += 2; continue; }
        if (source[i] === quote || (source[i] === '\n' && quote !== '`')) { i++; break; }
        i++;
      }
      tokens.push('str');
      continue;
    }
    if (/[A-Za-z0-9_$]/.test(c)) {
      word += c;
      i++;
      continue;
    }
    flush();
    if (!/\s/.test(c)) tokens.push(c);
    i++;
  }
  flush();
  return tokens;
}

/** Whitespace/case-insensitive normalized text (tokens joined by single spaces). */
export function normalizeCode(source: string): string {
  return tokenizeCode(source).join(' ');
}

/** Deterministic hash of a normalized token stream — fast exact-duplicate prefilter. */
export function normalizedCodeHash(normalized: string): string {
  return createHash('sha256').update(normalized).digest('hex').slice(0, 32);
}

/** Set of k-token shingles. Streams shorter than k fall back to one whole-text shingle. */
export function codeShingles(tokens: string[], k: number = SHINGLE_K): Set<string> {
  if (tokens.length === 0) return new Set();
  if (tokens.length < k) return new Set([tokens.join(' ')]);
  const shingles = new Set<string>();
  for (let i = 0; i + k <= tokens.length; i++) {
    shingles.add(tokens.slice(i, i + k).join(' '));
  }
  return shingles;
}

/** Jaccard similarity of two sets (0 when both are empty — nothing in common to score). */
export function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 && b.size === 0) return 0;
  let inter = 0;
  for (const s of a) if (b.has(s)) inter++;
  return inter / (a.size + b.size - inter);
}

/**
 * Similarity of two raw sources in [0, 1]. Identical modulo comments,
 * whitespace, identifier-independent formatting and casing → 1. The
 * length-ratio pre-filter returns 0 early for wildly different sizes.
 */
export function codeSimilarity(a: string, b: string): number {
  const ra = String(a ?? '');
  const rb = String(b ?? '');
  if (!ra.trim() || !rb.trim()) return 0;
  const shorter = Math.min(ra.length, rb.length);
  const longer = Math.max(ra.length, rb.length);
  if (shorter / longer < MIN_LENGTH_RATIO) return 0;
  return jaccard(codeShingles(tokenizeCode(ra)), codeShingles(tokenizeCode(rb)));
}
