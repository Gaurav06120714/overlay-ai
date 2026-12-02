import logger from './logger';

/*
 * Dependency-free circuit breaker + retry-with-jitter for flaky upstreams
 * (LeetCode / Codeforces / CodeChef scrape / HackerRank / GitHub).
 *
 * WHY: when a platform is down or rate-limiting, retrying every request just
 * makes it worse and slows every user. The breaker trips after N consecutive
 * failures and then FAILS FAST for a cooldown window — the caller (stats.service)
 * catches that and serves the last-known-good snapshot instead of hammering a
 * dead upstream. It self-heals via a half-open trial after the cooldown.
 *
 * States: closed (normal) → open (fail fast) → half-open (one trial) → closed/open.
 */

type State = 'closed' | 'open' | 'half-open';

export interface BreakerOptions {
  failureThreshold?: number; // consecutive failures before opening (default 5)
  cooldownMs?: number;       // how long to stay open before a half-open trial (default 30s)
}

export class CircuitBreaker {
  private state: State = 'closed';
  private failures = 0;
  private openedAt = 0;
  private readonly failureThreshold: number;
  private readonly cooldownMs: number;

  constructor(private readonly name: string, opts: BreakerOptions = {}) {
    this.failureThreshold = opts.failureThreshold ?? 5;
    this.cooldownMs = opts.cooldownMs ?? 30_000;
  }

  /** Run `fn` through the breaker. Throws immediately when open (fail fast). */
  async exec<T>(fn: () => Promise<T>): Promise<T> {
    if (this.state === 'open') {
      if (Date.now() - this.openedAt < this.cooldownMs) {
        throw new Error(`circuit '${this.name}' is open`);
      }
      // Cooldown elapsed → allow a single trial.
      this.state = 'half-open';
    }

    try {
      const result = await fn();
      this.onSuccess();
      return result;
    } catch (err) {
      this.onFailure();
      throw err;
    }
  }

  private onSuccess(): void {
    if (this.state !== 'closed') {
      logger.info({ breaker: this.name }, 'circuit closed (upstream recovered)');
    }
    this.state = 'closed';
    this.failures = 0;
  }

  private onFailure(): void {
    // A failed half-open trial re-opens immediately.
    if (this.state === 'half-open') {
      this.trip();
      return;
    }
    this.failures += 1;
    if (this.failures >= this.failureThreshold) this.trip();
  }

  private trip(): void {
    this.state = 'open';
    this.openedAt = Date.now();
    logger.warn(
      { breaker: this.name, failures: this.failures, cooldownMs: this.cooldownMs },
      'circuit opened (failing fast; serving fallbacks)',
    );
  }

  /** For diagnostics/metrics. */
  get status(): State {
    return this.state;
  }
}

// One breaker per upstream key (e.g. a platform name), created on first use.
const registry = new Map<string, CircuitBreaker>();
export function getBreaker(key: string, opts?: BreakerOptions): CircuitBreaker {
  let b = registry.get(key);
  if (!b) {
    b = new CircuitBreaker(key, opts);
    registry.set(key, b);
  }
  return b;
}

export interface RetryOptions {
  retries?: number;  // additional attempts after the first (default 2)
  baseMs?: number;   // base backoff (default 250ms)
  maxMs?: number;    // backoff cap (default 4s)
}

/**
 * Retry with exponential backoff + full jitter. Jitter spreads retries so many
 * users hitting a briefly-degraded upstream don't synchronise into a thundering herd.
 */
export async function retryWithJitter<T>(fn: () => Promise<T>, opts: RetryOptions = {}): Promise<T> {
  const retries = opts.retries ?? 2;
  const baseMs = opts.baseMs ?? 250;
  const maxMs = opts.maxMs ?? 4_000;

  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (attempt === retries) break;
      const backoff = Math.min(maxMs, baseMs * 2 ** attempt);
      const delay = Math.floor(Math.random() * backoff); // full jitter: [0, backoff)
      await new Promise((r) => setTimeout(r, delay));
    }
  }
  throw lastErr;
}

/** Convenience: run `fn` through the named breaker with retry-with-jitter inside. */
export function resilient<T>(
  key: string,
  fn: () => Promise<T>,
  opts: { breaker?: BreakerOptions; retry?: RetryOptions } = {},
): Promise<T> {
  return getBreaker(key, opts.breaker).exec(() => retryWithJitter(fn, opts.retry));
}
