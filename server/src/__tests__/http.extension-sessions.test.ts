import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../app';
import { signToken } from '../utils/jwt';
import { redis } from '../lib/redis';

// The extension-session registry lives in Redis — mock it so the HTTP layer is
// tested end-to-end (requireAuth denylist check + controller) without a live Redis.
vi.mock('../lib/redis', () => ({
  redis: {
    exists: vi.fn(),
    zrevrange: vi.fn(),
    zrange: vi.fn(),
    zrem: vi.fn(),
    set: vi.fn(),
    del: vi.fn(),
  },
  // contest-queue (imported transitively via the app's contest routes) needs this.
  bullConnection: { url: 'redis://localhost:6379', maxRetriesPerRequest: null },
}));

// requireAuth's fire-and-forget lastSeen heartbeat must not try to reach Postgres.
vi.mock('../lib/prisma', () => ({
  default: { user: { update: vi.fn().mockResolvedValue({}) } },
}));

const app = createApp();

const USER_ID = 'user-1';
const registryKey = `ext_sessions:${USER_ID}`;
const denyKey = (jti: string) => `revoked_ext:${jti}`;

const member = (jti: string, iat: number, ua = 'Mozilla/5.0 TestBrowser') =>
  JSON.stringify({ jti, iat, ua });

const extToken = (jti: string) => signToken({ userId: USER_ID, tokenKind: 'extension', jti }, '7d');
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

describe('extension-session endpoints (list + per-session revocation)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(redis.exists).mockResolvedValue(0);
    vi.mocked(redis.zrevrange).mockResolvedValue([]);
    vi.mocked(redis.zrange).mockResolvedValue([]);
    vi.mocked(redis.zrem).mockResolvedValue(1);
    vi.mocked(redis.set).mockResolvedValue('OK');
    vi.mocked(redis.del).mockResolvedValue(1);
  });

  it('rejects anonymous GET /api/auth/extension/sessions with 401', async () => {
    const res = await request(app).get('/api/auth/extension/sessions');
    expect(res.status).toBe(401);
  });

  it('rejects anonymous DELETE /api/auth/extension/sessions/:jti with 401', async () => {
    const res = await request(app).delete('/api/auth/extension/sessions/123e4567-e89b-12d3-a456-426614174000');
    expect(res.status).toBe(401);
  });

  it('lists the caller’s sessions parsed from the registry (newest first)', async () => {
    const now = Date.now();
    vi.mocked(redis.zrevrange).mockResolvedValue([
      member('b'.repeat(36), now, 'UA-B'),
      member('a'.repeat(36), now - 60_000, 'UA-A'),
    ]);

    const res = await request(app)
      .get('/api/auth/extension/sessions')
      .set(bearer(extToken('c'.repeat(36))));

    expect(res.status).toBe(200);
    expect(res.body.sessions).toEqual([
      { jti: 'b'.repeat(36), issuedAt: now, userAgent: 'UA-B' },
      { jti: 'a'.repeat(36), issuedAt: now - 60_000, userAgent: 'UA-A' },
    ]);
    // Scoped to the caller's registry key only.
    expect(redis.zrevrange).toHaveBeenCalledWith(registryKey, 0, -1);
  });

  it('returns an empty list when no extension session was ever minted', async () => {
    const res = await request(app)
      .get('/api/auth/extension/sessions')
      .set(bearer(extToken('d'.repeat(36))));

    expect(res.status).toBe(200);
    expect(res.body.sessions).toEqual([]);
  });

  it('rejects a revoked extension token at the auth gate (401 Session revoked)', async () => {
    vi.mocked(redis.exists).mockResolvedValue(1); // denylist hit for this jti

    const res = await request(app)
      .get('/api/auth/extension/sessions')
      .set(bearer(extToken('e'.repeat(36))));

    expect(res.status).toBe(401);
    expect(res.body.error).toMatch(/revoked/i);
    expect(redis.exists).toHaveBeenCalledWith(denyKey('e'.repeat(36)));
  });

  it('rejects a malformed jti with 400 before touching the registry', async () => {
    const res = await request(app)
      .delete('/api/auth/extension/sessions/not-a-valid-jti!')
      .set(bearer(extToken('f'.repeat(36))));

    expect(res.status).toBe(400);
    expect(redis.zrange).not.toHaveBeenCalled();
  });

  it('404s when revoking a jti that does not belong to the caller', async () => {
    vi.mocked(redis.zrange).mockResolvedValue([member('other-jti', Date.now())]);

    const res = await request(app)
      .delete('/api/auth/extension/sessions/123e4567-e89b-12d3-a456-426614174000')
      .set(bearer(extToken('9'.repeat(36))));

    expect(res.status).toBe(404);
    expect(redis.set).not.toHaveBeenCalled(); // no denylist write
  });

  it('revokes an owned session: removes it and denylists the jti for its remaining TTL', async () => {
    const jti = '123e4567-e89b-12d3-a456-426614174000';
    const iat = Date.now() - 1000; // fresh token → remaining TTL ≈ full 7d
    vi.mocked(redis.zrange).mockResolvedValue([member(jti, iat)]);

    const res = await request(app)
      .delete(`/api/auth/extension/sessions/${jti}`)
      .set(bearer(extToken('9'.repeat(36))));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
    expect(redis.zrem).toHaveBeenCalledWith(registryKey, member(jti, iat));
    expect(redis.set).toHaveBeenCalledWith(
      denyKey(jti),
      '1',
      'EX',
      expect.any(Number),
    );
    const ttl = Number(vi.mocked(redis.set).mock.calls[0]![3]);
    expect(ttl).toBeGreaterThanOrEqual(60);
    expect(ttl).toBeLessThanOrEqual(7 * 24 * 3600);
  });

  it('revokes all sessions and reports how many died', async () => {
    const jtiA = 'a'.repeat(36);
    const jtiB = 'b'.repeat(36);
    const m1 = member(jtiA, Date.now());
    const m2 = member(jtiB, Date.now());
    vi.mocked(redis.zrevrange).mockResolvedValue([m2, m1]);
    vi.mocked(redis.zrange).mockResolvedValue([m1, m2]);

    const res = await request(app)
      .delete('/api/auth/extension/sessions')
      .set(bearer(extToken('c'.repeat(36))));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true, revoked: 2 });
    expect(redis.del).toHaveBeenCalledWith(registryKey);
  });
});
