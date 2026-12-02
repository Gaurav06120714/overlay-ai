import axios, { type AxiosInstance } from 'axios';
import logger from './logger';

const GITHUB_API = 'https://api.github.com';

// Rate-limit retry policy (per request, applied by the interceptor below):
const MAX_RETRIES = 3;
const BASE_BACKOFF_MS = 1000; // 1s → 2s → 4s (+ jitter)
const MAX_WAIT_MS = 30_000; // never stall a worker job longer than this per attempt

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Full-jitter exponential backoff, clamped to MAX_WAIT_MS. */
function backoffMs(attempt: number): number {
  const exp = Math.min(BASE_BACKOFF_MS * 2 ** attempt, MAX_WAIT_MS);
  return Math.floor(Math.random() * exp);
}

/**
 * Is this 429/403 actually a RATE LIMIT (vs a genuine 403 permission error)?
 * GitHub signals both primary and secondary rate limits with x-ratelimit-remaining: 0
 * and usually a Retry-After (seconds). A plain forbidden has remaining > 0.
 */
function isRateLimited(err: unknown): boolean {
  const res = (err as { response?: { status?: number; headers?: Record<string, unknown> } })
    ?.response;
  if (!res) return false;
  if (res.status !== 429 && res.status !== 403) return false;
  return String(res.headers?.['x-ratelimit-remaining'] ?? '') === '0' || res.status === 429;
}

function retryAfterMs(err: unknown): number | null {
  const h = (err as { response?: { headers?: Record<string, unknown> } })?.response?.headers;
  const raw = h?.['retry-after'];
  if (raw === undefined || raw === null) return null;
  const sec = Number(raw);
  if (!Number.isFinite(sec) || sec < 0) return null;
  return Math.min(sec * 1000, MAX_WAIT_MS);
}

async function rateLimitRetryInterceptor(err: unknown): Promise<unknown> {
  const config = (err as { config?: any })?.config;
  if (!config || !isRateLimited(err)) throw err;

  const attempt = Number(config.__rateLimitRetries ?? 0);
  if (attempt >= MAX_RETRIES) {
    logger.warn({ url: config.url }, 'github rate limit: retries exhausted');
    throw err;
  }
  config.__rateLimitRetries = attempt + 1;

  // Prefer GitHub's own Retry-After; fall back to jittered exponential backoff.
  const waitMs = retryAfterMs(err) ?? backoffMs(attempt);
  logger.warn(
    { url: config.url, attempt: attempt + 1, waitMs },
    'github rate limited — backing off before retry',
  );
  await sleep(waitMs);
  return axios.request(config);
}

// Exposed for tests only.
export const __testing = { isRateLimited, retryAfterMs, backoffMs, rateLimitRetryInterceptor };

// Build a GitHub REST client authenticated with the user's (decrypted) OAuth token.
export function githubApi(token: string): AxiosInstance {
  const api = axios.create({
    baseURL: GITHUB_API,
    timeout: 20000,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'Overlay-git-service',
    },
  });

  // Respect 429 / secondary rate limits automatically instead of failing the sync:
  // honor Retry-After when GitHub sends it, else full-jitter exponential backoff.
  api.interceptors.response.use(
    (res) => res,
    (err) => rateLimitRetryInterceptor(err),
  );

  return api;
}
