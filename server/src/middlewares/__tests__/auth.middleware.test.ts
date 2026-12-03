import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../utils/jwt', () => ({ verifyToken: vi.fn() }));
// Run the wrapped continuation synchronously so we can assert on next().
vi.mock('../../lib/rls-context', () => ({
  withRlsContext: (_userId: string, fn: () => void) => fn(),
}));

vi.mock('../../lib/bans', () => ({ isBanned: vi.fn().mockResolvedValue(false) }));

import { requireAuth } from '../auth.middleware';
import { verifyToken } from '../../utils/jwt';
import { isBanned } from '../../lib/bans';

const mockedVerify = vi.mocked(verifyToken);
const mockedBanned = vi.mocked(isBanned);

function ctx(over: Partial<{ cookies: any; headers: any }> = {}) {
  const req: any = { cookies: over.cookies ?? {}, headers: over.headers ?? {} };
  const res: any = { status: vi.fn().mockReturnThis(), json: vi.fn() };
  const next = vi.fn();
  return { req, res, next };
}

describe('requireAuth (BOLA / authentication gate)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('rejects with 401 when no token is present', () => {
    const { req, res, next } = ctx();
    requireAuth(req, res, next);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  it('rejects with 401 when the token is invalid/expired', () => {
    mockedVerify.mockImplementation(() => {
      throw new Error('jwt expired');
    });
    const { req, res, next } = ctx({ cookies: { cv_access: 'bad.token' } });
    requireAuth(req, res, next);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  it('accepts a valid HttpOnly cookie token and binds req.user (the RLS identity)', async () => {
    mockedVerify.mockReturnValue({ userId: 'user-1' } as any);
    const { req, res, next } = ctx({ cookies: { cv_access: 'good.token' } });
    await requireAuth(req, res, next);
    expect(req.user).toEqual({ userId: 'user-1' });
    expect(next).toHaveBeenCalled();
    expect(res.status).not.toHaveBeenCalledWith(401);
  });

  it('accepts a Bearer header token (extension / API clients)', async () => {
    mockedVerify.mockReturnValue({ userId: 'user-2' } as any);
    const { req, res, next } = ctx({ headers: { authorization: 'Bearer good.token' } });
    await requireAuth(req, res, next);
    expect(req.user).toEqual({ userId: 'user-2' });
    expect(next).toHaveBeenCalled();
  });

  it('refuses a banned account with 403 even when its token is valid', async () => {
    mockedVerify.mockReturnValue({ userId: 'banned-1' } as any);
    mockedBanned.mockResolvedValueOnce(true);
    const { req, res, next } = ctx({ cookies: { cv_access: 'good.token' } });
    await requireAuth(req, res, next);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
  });
});
