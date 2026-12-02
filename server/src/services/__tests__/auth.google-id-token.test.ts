import { describe, it, expect, vi, beforeEach } from 'vitest';

// "Sign in with Google" button path: the server accepts a Google ID token only when Google vouches
// for it, it was issued to this site's client, and the email is verified.
const CLIENT = 'test-client.apps.googleusercontent.com';
process.env.GOOGLE_CLIENT_ID = CLIENT;

const get = vi.fn();
vi.mock('axios', () => ({ default: { get: (...a: unknown[]) => get(...a), post: vi.fn() } }));

const user = { id: 'u1', handle: 'ada', githubLogin: null, displayName: 'Ada', avatarUrl: null };
const tx = {
  user: { findFirst: vi.fn(async () => user), update: vi.fn(async () => user), findUnique: vi.fn(), create: vi.fn() },
  oAuthIdentity: { upsert: vi.fn() },
};
vi.mock('../../lib/prisma', () => ({
  default: {},
  adminPrisma: { $transaction: (fn: (t: typeof tx) => unknown) => fn(tx) },
}));

const token = (o: Record<string, unknown>) => ({
  data: { aud: CLIENT, iss: 'https://accounts.google.com', sub: '42', email: 'ada@example.com', email_verified: 'true', name: 'Ada', ...o },
});

describe('AuthService.authenticateWithGoogle with an ID token', () => {
  let AuthService: typeof import('../auth.service').AuthService;
  beforeEach(async () => {
    vi.clearAllMocks();
    AuthService = (await import('../auth.service')).AuthService;
    vi.spyOn(AuthService as any, 'createSession').mockResolvedValue({ accessToken: 'a', refreshToken: 'r' });
  });

  it('signs in a valid token for this client', async () => {
    get.mockResolvedValue(token({}));
    const r = await AuthService.authenticateWithGoogle(undefined as any, undefined as any, {} as any, 'id-token');
    expect(get).toHaveBeenCalledWith('https://oauth2.googleapis.com/tokeninfo', { params: { id_token: 'id-token' } });
    expect(r.user.handle).toBe('ada');
    expect(tx.oAuthIdentity.upsert).toHaveBeenCalled();
  });

  it.each([
    ['another site', { aud: 'someone-else' }],
    ['a forged issuer', { iss: 'evil.example' }],
    ['an unverified email', { email_verified: 'false' }],
  ])('rejects a token from %s', async (_label, bad) => {
    get.mockResolvedValue(token(bad));
    await expect(AuthService.authenticateWithGoogle(undefined as any, undefined as any, {} as any, 'id-token')).rejects.toThrow();
    expect(tx.oAuthIdentity.upsert).not.toHaveBeenCalled();
  });

  it('rejects a token Google refuses', async () => {
    get.mockRejectedValue(new Error('400 invalid_token'));
    await expect(AuthService.authenticateWithGoogle(undefined as any, undefined as any, {} as any, 'junk')).rejects.toThrow();
  });
});
