import { describe, it, expect, vi, beforeEach } from 'vitest';

// In-memory Redis stub: incr counts per key, expire is a no-op.
const store = new Map<string, number>();
vi.mock('../../lib/redis', () => ({
  redis: {
    incr: vi.fn(async (k: string) => {
      const n = (store.get(k) ?? 0) + 1;
      store.set(k, n);
      return n;
    }),
    expire: vi.fn(async () => 1),
  },
}));

import { globalRateLimit } from '../rateLimit.middleware';

function mockReqRes(path: string, ip = '1.2.3.4') {
  const req = { path, ip } as any;
  const res = {
    statusCode: 0,
    headers: {} as Record<string, string>,
    setHeader(k: string, v: string) { this.headers[k] = v; },
    status(c: number) { this.statusCode = c; return this; },
    json() { return this; },
  } as any;
  return { req, res };
}

describe('globalRateLimit', () => {
  beforeEach(() => store.clear());

  it('allows up to max, then 429s', async () => {
    const mw = globalRateLimit({ windowSec: 60, max: 3 });
    const next = vi.fn();
    for (let i = 0; i < 3; i++) {
      const { req, res } = mockReqRes('/api/stats');
      await mw(req, res, next);
      expect(res.statusCode).toBe(0); // allowed
    }
    expect(next).toHaveBeenCalledTimes(3);

    // 4th request over the cap → blocked.
    const { req, res } = mockReqRes('/api/stats');
    const blocked = vi.fn();
    await mw(req, res, blocked);
    expect(res.statusCode).toBe(429);
    expect(res.headers['Retry-After']).toBe('60');
    expect(blocked).not.toHaveBeenCalled();
  });

  it('never throttles health paths', async () => {
    const mw = globalRateLimit({ windowSec: 60, max: 1 });
    const next = vi.fn();
    for (let i = 0; i < 5; i++) {
      const { req, res } = mockReqRes('/api/health');
      await mw(req, res, next);
      expect(res.statusCode).toBe(0);
    }
    expect(next).toHaveBeenCalledTimes(5);
  });

  it('keys per IP (separate IPs have separate budgets)', async () => {
    const mw = globalRateLimit({ windowSec: 60, max: 1 });
    const a = mockReqRes('/api/stats', '10.0.0.1');
    const b = mockReqRes('/api/stats', '10.0.0.2');
    const next = vi.fn();
    await mw(a.req, a.res, next);
    await mw(b.req, b.res, next);
    expect(a.res.statusCode).toBe(0);
    expect(b.res.statusCode).toBe(0); // different IP, not blocked
    expect(next).toHaveBeenCalledTimes(2);
  });
});
