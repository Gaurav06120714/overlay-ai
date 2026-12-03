import axios from 'axios';
import { OAuthProvider } from '@prisma/client';
import prisma from '../lib/prisma';
import logger from '../lib/logger';
import { env } from '../config/env';
import { decryptToken } from '../lib/crypto';

export interface UserSettingsPayload {
  displayName?: string;
  handle?: string;
  publicProfileEnabled?: boolean;
  settings?: any; // The JSON blob
}

export class SettingsService {
  static async getSettings(userId: string) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        handle: true,
        displayName: true,
        email: true,
        githubLogin: true,
        avatarUrl: true,
        publicProfileEnabled: true,
        settings: true,
      },
    });

    if (!user) {
      throw new Error('User not found');
    }

    return user;
  }

  static async updateSettings(userId: string, data: UserSettingsPayload) {
    // Basic validation for handle if it's being updated
    if (data.handle !== undefined) {
      const handleRegex = /^[a-zA-Z0-9-]+$/;
      if (!handleRegex.test(data.handle)) {
        throw new Error('Handle can only contain alphanumeric characters and dashes');
      }

      // Check for uniqueness
      const existing = await prisma.user.findUnique({ where: { handle: data.handle } });
      if (existing && existing.id !== userId) {
        throw new Error('Handle is already taken');
      }
    }

    // Since settings is a JSON blob, we want to deep merge it, 
    // but Prisma doesn't support deep JSON merge easily in an update.
    // So we fetch the current settings first if we need to update it.
    let mergedSettings = undefined;
    if (data.settings !== undefined) {
      const currentUser = await prisma.user.findUnique({
        where: { id: userId },
        select: { settings: true },
      });
      const currentSettings = (currentUser?.settings as any) || {};
      
      // Simple shallow merge for top-level keys in the settings JSON 
      // (like sync, notifications, appearance)
      mergedSettings = {
        ...currentSettings,
        ...data.settings
      };
    }

    const updatedUser = await prisma.user.update({
      where: { id: userId },
      data: {
        ...(data.displayName !== undefined && { displayName: data.displayName }),
        ...(data.handle !== undefined && { handle: data.handle }),
        ...(data.publicProfileEnabled !== undefined && { publicProfileEnabled: data.publicProfileEnabled }),
        ...(mergedSettings !== undefined && { settings: mergedSettings }),
      },
      select: {
        id: true,
        handle: true,
        displayName: true,
        email: true,
        githubLogin: true,
        publicProfileEnabled: true,
        settings: true,
      },
    });

    return updatedUser;
  }

  /**
   * GDPR data portability — return everything we hold about the user as JSON.
   * Deliberately excludes secrets: connection session tokens (encrypted) and any
   * OAuth token ciphertext are never included in an export.
   */
  static async exportUserData(userId: string) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        handle: true,
        displayName: true,
        email: true,
        githubLogin: true,
        avatarUrl: true,
        plan: true,
        publicProfileEnabled: true,
        settings: true,
        createdAt: true,
        connections: {
          select: { platform: true, username: true, syncEnabled: true, tokenStatus: true, createdAt: true },
        },
        interviewSessions: {
          select: { kind: true, title: true, mode: true, startedAt: true, durationSec: true, questions: true, avgScore: true, rounds: true, recap: true },
          orderBy: { startedAt: 'desc' },
        },
      },
    });
    if (!user) throw new Error('User not found');
    return { exportedAt: new Date().toISOString(), user };
  }

  /**
   * Right-to-erasure — permanently delete the account. The schema declares
   * onDelete: Cascade on every user relation, so this purges connections AND
   * their ConnectionSecret rows (the encrypted platform/GitHub tokens), plus
   * notifications, follows, messages, sync runs, etc.
   */
  static async deleteAccount(userId: string) {
    await this.revokeGithubGrant(userId); // best-effort; must not block deletion
    await prisma.user.delete({ where: { id: userId } });
    logger.warn({ userId }, 'Account deleted — all user data and tokens purged');
  }

  /**
   * Ask GitHub to revoke our OAuth grant so the (soon-deleted) user's token can
   * no longer be used. Best-effort: any failure is logged and swallowed so the
   * DB deletion (which itself purges the encrypted token) always proceeds.
   */
  private static async revokeGithubGrant(userId: string) {
    if (!env.GITHUB_CLIENT_ID || !env.GITHUB_CLIENT_SECRET) return;
    try {
      const identity = await prisma.oAuthIdentity.findFirst({
        where: { userId, provider: OAuthProvider.github },
        select: { accessTokenCipher: true, tokenIv: true },
      });
      if (!identity) return;

      const token = decryptToken(Buffer.from(identity.accessTokenCipher), Buffer.from(identity.tokenIv));
      await axios.delete(`https://api.github.com/applications/${env.GITHUB_CLIENT_ID}/grant`, {
        auth: { username: env.GITHUB_CLIENT_ID, password: env.GITHUB_CLIENT_SECRET },
        data: { access_token: token },
        headers: { Accept: 'application/vnd.github+json' },
        timeout: 8000,
      });
      logger.info({ userId }, 'Revoked GitHub OAuth grant on account deletion');
    } catch (err: any) {
      logger.warn({ userId, err: err?.message }, 'GitHub token revoke failed (continuing with deletion)');
    }
  }

  /**
   * Store an uploaded profile image (base64 data URL, ≤10MB) and point the user's
   * avatarUrl at our public avatar route so it renders everywhere (profile, leaderboard,
   * chat). Reuses the message_attachments table for image bytes — no schema change.
   * `origin` is the request's scheme+host (e.g. https://api.example.com); the served URL
   * is `${origin}/api/public/avatar/:id`, which is unauthenticated (avatars are public).
   */
  static async setAvatar(userId: string, dataUrl: string, origin: string): Promise<{ avatarUrl: string }> {
    const m = /^data:(image\/(?:png|jpe?g|gif|webp));base64,(.+)$/i.exec(dataUrl || '');
    if (!m) throw new Error('Only PNG, JPEG, GIF or WebP images are allowed');
    const buf = Buffer.from(m[2], 'base64');
    if (buf.length === 0) throw new Error('Empty image');
    if (buf.length > 10 * 1024 * 1024) throw new Error('Image too large (max 10MB)');

    const att = await prisma.messageAttachment.create({
      data: { ownerId: userId, mime: m[1], data: buf },
      select: { id: true },
    });
    const avatarUrl = `${origin}/api/public/avatar/${att.id}`;
    await prisma.user.update({ where: { id: userId }, data: { avatarUrl } });
    return { avatarUrl };
  }
}
