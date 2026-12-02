import { describe, it, expect, vi } from 'vitest';
import { CircuitBreaker, retryWithJitter } from '../circuit-breaker';

const fail = () => Promise.reject(new Error('upstream down'));
const ok = () => Promise.resolve('ok');

describe('CircuitBreaker', () => {
  it('opens after the failure threshold and then fails fast', async () => {
    const b = new CircuitBreaker('t', { failureThreshold: 3, cooldownMs: 1000 });
    for (let i = 0; i < 3; i++) {
      await expect(b.exec(fail)).rejects.toThrow('upstream down');
    }
    expect(b.status).toBe('open');
    // Now open → fails fast without calling fn.
    const spy = vi.fn(fail);
    await expect(b.exec(spy)).rejects.toThrow(/circuit 't' is open/);
    expect(spy).not.toHaveBeenCalled();
  });

  it('half-opens after cooldown and closes on a successful trial', async () => {
    vi.useFakeTimers();
    try {
      const b = new CircuitBreaker('t2', { failureThreshold: 1, cooldownMs: 500 });
      await expect(b.exec(fail)).rejects.toThrow();
      expect(b.status).toBe('open');
      vi.advanceTimersByTime(600); // cooldown elapsed
      await expect(b.exec(ok)).resolves.toBe('ok'); // half-open trial succeeds
      expect(b.status).toBe('closed');
    } finally {
      vi.useRealTimers();
    }
  });

  it('re-opens immediately if the half-open trial fails', async () => {
    vi.useFakeTimers();
    try {
      const b = new CircuitBreaker('t3', { failureThreshold: 1, cooldownMs: 500 });
      await expect(b.exec(fail)).rejects.toThrow();
      vi.advanceTimersByTime(600);
      await expect(b.exec(fail)).rejects.toThrow('upstream down'); // half-open trial fails
      expect(b.status).toBe('open');
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('retryWithJitter', () => {
  it('retries then succeeds', async () => {
    let n = 0;
    const fn = vi.fn(async () => {
      n++;
      if (n < 3) throw new Error('transient');
      return 'done';
    });
    await expect(retryWithJitter(fn, { retries: 3, baseMs: 0 })).resolves.toBe('done');
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it('throws the last error after exhausting retries', async () => {
    const fn = vi.fn(fail);
    await expect(retryWithJitter(fn, { retries: 2, baseMs: 0 })).rejects.toThrow('upstream down');
    expect(fn).toHaveBeenCalledTimes(3); // initial + 2 retries
  });
});
