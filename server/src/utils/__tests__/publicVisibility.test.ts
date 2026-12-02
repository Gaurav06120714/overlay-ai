import { describe, it, expect } from 'vitest';
import { filterConnectionsForPublic, PublicConnectionLike } from '../publicVisibility';

const conn = (platform: string, verified: boolean): PublicConnectionLike & { id: string } => ({
  id: `${platform}-1`,
  platform,
  username: `user-${platform}`,
  verified,
  verifiedAt: verified ? new Date() : null,
});

describe('filterConnectionsForPublic', () => {
  it('includes only verified connections when at least one is verified', () => {
    const result = filterConnectionsForPublic([
      conn('leetcode', true),
      conn('codeforces', false),
    ]);

    expect(result.included.map((c) => c.platform)).toEqual(['leetcode']);
    expect(result.excluded.map((c) => c.platform)).toEqual(['codeforces']);
    expect(result.unverified).toBe(false);
  });

  it('keeps everything public (legacy mode) when NO connection is verified, flagging the notice', () => {
    const connections = [conn('leetcode', false), conn('codechef', false)];
    const result = filterConnectionsForPublic(connections);

    expect(result.included).toEqual(connections);
    expect(result.excluded).toEqual([]);
    expect(result.unverified).toBe(true);
  });

  it('returns empty output without a notice when there are no connections', () => {
    const result = filterConnectionsForPublic([]);

    expect(result.included).toEqual([]);
    expect(result.excluded).toEqual([]);
    expect(result.unverified).toBe(false);
  });

  it('includes every connection when all are verified', () => {
    const connections = [conn('leetcode', true), conn('hackerrank', true)];
    const result = filterConnectionsForPublic(connections);

    expect(result.included).toEqual(connections);
    expect(result.excluded).toEqual([]);
    expect(result.unverified).toBe(false);
  });
});
