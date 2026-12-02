import crypto from 'crypto';
import axios from 'axios';
import { PlatformType } from '@prisma/client';
import prisma from '../lib/prisma';
import logger from '../lib/logger';
import { redis } from '../lib/redis';

// Method B (profile-token) from docs/PLATFORM_OWNERSHIP_VERIFICATION.md — proves
// account ownership without needing platform OAuth (none of the 4 platforms offer
// it) or the browser extension. The user pastes a one-time token into any editable
// field on their public profile; we fetch that public profile server-side and
// check the token is present. Only the account owner can edit that profile.

const FIELD_HINT: Record<PlatformType, string> = {
  leetcode: 'your "About Me" bio (leetcode.com/profile/ → Edit Profile)',
  codeforces: 'your first or last name (codeforces.com/settings/social)',
  codechef: 'your name (codechef.com/edit-profile)',
  hackerrank: 'your "About" section (hackerrank.com/settings)',
} as any;

function makeToken(): string {
  return `overlay-verify-${crypto.randomBytes(4).toString('hex')}`;
}

/** Fetch a text blob of the platform's public profile to search for the token. */
async function fetchProfileText(platform: PlatformType, username: string): Promise<string | null> {
  try {
    if (platform === PlatformType.leetcode) {
      const res = await axios.post(
        'https://leetcode.com/graphql',
        {
          query: `query($username: String!) { matchedUser(username: $username) { profile { aboutMe realName } } }`,
          variables: { username },
        },
        { timeout: 8000 },
      );
      const profile = res.data?.data?.matchedUser?.profile;
      return profile ? JSON.stringify(profile) : null;
    }

    if (platform === PlatformType.codeforces) {
      const res = await axios.get(`https://codeforces.com/api/user.info?handles=${encodeURIComponent(username)}`, {
        timeout: 8000,
      });
      if (res.data?.status !== 'OK') return null;
      return JSON.stringify(res.data.result?.[0] || {});
    }

    if (platform === PlatformType.codechef) {
      const res = await axios.get(`https://www.codechef.com/users/${encodeURIComponent(username)}`, {
        headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36' },
        timeout: 10000,
      });
      return typeof res.data === 'string' ? res.data : null;
    }

    if (platform === PlatformType.hackerrank) {
      const res = await axios.get(`https://www.hackerrank.com/rest/hackers/${encodeURIComponent(username)}`, {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        timeout: 8000,
      });
      return res.data ? JSON.stringify(res.data) : null;
    }

    return null;
  } catch (err) {
    logger.warn({ err, platform, username }, 'Verification profile fetch failed');
    return null;
  }
}

export class PlatformVerificationService {
  /** A successful verification changes what the public profile may show — drop
   * its cached copy so viewers don't wait out the 15-minute TTL. */
  private static async bustPublicProfileCache(userId: string) {
    try {
      const user = await prisma.user.findUnique({ where: { id: userId }, select: { handle: true } });
      if (user) await redis.del(`public:${user.handle}`);
    } catch (err) {
      logger.warn({ err }, 'Failed to bust public profile cache after verification');
    }
  }

  static fieldHint(platform: PlatformType): string {
    return (FIELD_HINT as any)[platform] || 'your public profile';
  }

  /** Issue a fresh token for the user to paste into their platform profile. */
  static async startVerification(userId: string, platform: PlatformType) {
    const connection = await prisma.connection.findUnique({ where: { userId_platform: { userId, platform } } });
    if (!connection) throw new Error('Connect this platform first');

    const token = makeToken();
    await prisma.connection.update({
      where: { userId_platform: { userId, platform } },
      data: { verifyToken: token },
    });

    return { token, field: this.fieldHint(platform), username: connection.username };
  }

  /** Check whether the pending token is now present on the public profile. */
  static async checkVerification(userId: string, platform: PlatformType) {
    const connection = await prisma.connection.findUnique({ where: { userId_platform: { userId, platform } } });
    if (!connection) throw new Error('Connect this platform first');
    if (!connection.verifyToken) throw new Error('Start verification first');

    const text = await fetchProfileText(platform, connection.username);
    const found = !!text && text.includes(connection.verifyToken);

    if (!found) return { verified: false };

    await prisma.connection.update({
      where: { userId_platform: { userId, platform } },
      data: { verified: true, verifiedAt: new Date(), verificationMethod: 'profile_token', verifyToken: null },
    });
    await this.bustPublicProfileCache(userId);

    return { verified: true };
  }

  /**
   * Method A — the browser extension reports the handle it observed signed in
   * on the platform's own page (runs in the user's authenticated session, so
   * only the real account owner can be signed in as that handle). Trusted iff
   * it exactly matches the connected username.
   */
  static async verifyViaExtension(userId: string, platform: PlatformType, reportedHandle: string) {
    const connection = await prisma.connection.findUnique({ where: { userId_platform: { userId, platform } } });
    if (!connection) throw new Error('Connect this platform first');

    const matches = reportedHandle.trim().toLowerCase() === connection.username.trim().toLowerCase();
    if (!matches) return { verified: false };

    await prisma.connection.update({
      where: { userId_platform: { userId, platform } },
      data: { verified: true, verifiedAt: new Date(), verificationMethod: 'extension', verifyToken: null },
    });
    await this.bustPublicProfileCache(userId);

    return { verified: true };
  }
}
