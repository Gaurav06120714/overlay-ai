import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../lib/prisma', () => ({
  default: {
    user: { findUnique: vi.fn() },
    connection: { findMany: vi.fn() },
    problem: { findMany: vi.fn() },
  },
}));
vi.mock('../../lib/redis', () => ({
  redis: { get: vi.fn().mockResolvedValue(null), setex: vi.fn().mockResolvedValue('OK') },
}));
vi.mock('../../lib/logger', () => ({ default: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));
vi.mock('../stats.service', () => ({
  StatsService: { getAggregatedStatsForConnections: vi.fn() },
}));
vi.mock('../follow.service', () => ({
  FollowService: { getFollowStats: vi.fn() },
}));

import prisma from '../../lib/prisma';
import { PublicService } from '../public.service';
import { StatsService } from '../stats.service';
import { FollowService } from '../follow.service';

const mockUser = (over: Record<string, unknown> = {}) => {
  vi.mocked(prisma.user.findUnique).mockResolvedValue({
    id: 'u1',
    handle: 'alice',
    displayName: 'Alice',
    avatarUrl: null,
    selectedBadge: null,
    publicProfileEnabled: true,
    ...over,
  } as any);
};

// Unique handles per test keep the Redis-mocked reads (always null here) honest
// and mirror the cache-key-per-user behaviour of the real service.
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(FollowService.getFollowStats).mockResolvedValue({ followerCount: 0, followingCount: 0 } as any);
});

describe('PublicService.getPublicProfile — ownership-verification enforcement', () => {
  it('excludes unverified platforms from stats/topics/platforms when at least one connection is verified', async () => {
    mockUser();
    vi.mocked(prisma.connection.findMany).mockResolvedValue([
      { platform: 'leetcode', username: 'alice-lc', verified: true, verifiedAt: new Date() },
      { platform: 'codeforces', username: 'someone-else', verified: false, verifiedAt: null },
    ] as any);
    vi.mocked(StatsService.getAggregatedStatsForConnections).mockResolvedValue({
      totalSolved: 42,
      totalContests: 3,
      platforms: { leetcode: { total: 42, username: 'alice-lc' } },
    } as any);
    vi.mocked(prisma.problem.findMany).mockResolvedValue([{ topics: ['arrays'] }] as any);

    const profile = await PublicService.getPublicProfile('alice');

    // Only the verified platform is aggregated publicly
    expect(StatsService.getAggregatedStatsForConnections).toHaveBeenCalledWith('u1', [expect.objectContaining({ platform: 'leetcode' })]);
    expect(profile.stats.platforms.codeforces).toBeUndefined();
    expect(profile.platforms.map((c: any) => c.platform)).toEqual(['leetcode']);
    expect(profile.unverified).toBe(false);
    // Topic query is scoped to the publicly-visible platforms too
    expect(prisma.problem.findMany).toHaveBeenCalledWith({
      where: { userId: 'u1', platform: { in: ['leetcode'] } },
      select: { topics: true },
    });
  });

  it('keeps legacy behaviour (all connections visible) when none are verified, surfacing the notice flag', async () => {
    mockUser();
    vi.mocked(prisma.connection.findMany).mockResolvedValue([
      { platform: 'leetcode', username: 'alice-lc', verified: false, verifiedAt: null },
      { platform: 'codechef', username: 'alice-cc', verified: false, verifiedAt: null },
    ] as any);
    vi.mocked(StatsService.getAggregatedStatsForConnections).mockResolvedValue({
      totalSolved: 10,
      totalContests: 0,
      platforms: {},
    } as any);
    vi.mocked(prisma.problem.findMany).mockResolvedValue([]);

    const profile = await PublicService.getPublicProfile('alice');

    expect(StatsService.getAggregatedStatsForConnections).toHaveBeenCalledWith('u1', [expect.objectContaining({ platform: 'leetcode' }), expect.objectContaining({ platform: 'codechef' })]);
    expect(profile.platforms).toHaveLength(2);
    expect(profile.unverified).toBe(true);
  });

  it('returns an empty aggregate without a notice when the user has no connections', async () => {
    mockUser();
    vi.mocked(prisma.connection.findMany).mockResolvedValue([] as any);
    vi.mocked(StatsService.getAggregatedStatsForConnections).mockResolvedValue({
      totalSolved: 0,
      totalContests: 0,
      platforms: {},
    } as any);
    vi.mocked(prisma.problem.findMany).mockResolvedValue([]);

    const profile = await PublicService.getPublicProfile('alice');

    expect(StatsService.getAggregatedStatsForConnections).toHaveBeenCalledWith('u1', []);
    expect(profile.stats.totalSolved).toBe(0);
    expect(profile.platforms).toEqual([]);
    expect(profile.unverified).toBe(false);
  });

  it('includes every platform when all connections are verified', async () => {
    mockUser();
    vi.mocked(prisma.connection.findMany).mockResolvedValue([
      { platform: 'leetcode', username: 'alice-lc', verified: true, verifiedAt: new Date() },
      { platform: 'hackerrank', username: 'alice-hr', verified: true, verifiedAt: new Date() },
    ] as any);
    vi.mocked(StatsService.getAggregatedStatsForConnections).mockResolvedValue({
      totalSolved: 7,
      totalContests: 1,
      platforms: {},
    } as any);
    vi.mocked(prisma.problem.findMany).mockResolvedValue([]);

    const profile = await PublicService.getPublicProfile('alice');

    expect(StatsService.getAggregatedStatsForConnections).toHaveBeenCalledWith('u1', [expect.objectContaining({ platform: 'leetcode' }), expect.objectContaining({ platform: 'hackerrank' })]);
    expect(profile.platforms).toHaveLength(2);
    expect(profile.unverified).toBe(false);
  });
});
