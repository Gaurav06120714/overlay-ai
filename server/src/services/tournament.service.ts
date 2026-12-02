import prisma from '../lib/prisma';
import { ArenaService } from './arena.service';

/**
 * Tournaments / Club mode — Phase 4 (docs/EXTENSION_MULTIPLAYER_PLAN.md).
 *
 * A tournament groups several arenas under one 6-digit join code. Its leaderboard
 * aggregates each participant's total score across ALL of the tournament's arenas —
 * the "host automated live micro-tournaments for a college/club" flagship feature.
 * Mirrors the Arena service patterns (join code, owner-as-member-#1, safe errors).
 */

const MAX_NAME_LENGTH = 120;

const TOURNAMENT_SELECT = {
  id: true,
  ownerId: true,
  name: true,
  joinCode: true,
  createdAt: true,
} as const;

const MEMBER_SELECT = {
  id: true,
  joinedAt: true,
  user: { select: { id: true, handle: true, displayName: true, avatarUrl: true } },
} as const;

/** Allocate a unique 6-digit join code (retries on the rare collision). */
async function uniqueJoinCode(): Promise<string> {
  for (let i = 0; i < 12; i++) {
    const code = String(Math.floor(100000 + Math.random() * 900000));
    const exists = await prisma.tournament.findUnique({ where: { joinCode: code }, select: { id: true } });
    if (!exists) return code;
  }
  throw new Error('Could not allocate a join code');
}

export class TournamentService {
  /** Create a tournament owned by the caller (owner is member #1). */
  static async create(userId: string, input: { name?: string }) {
    const name = (input.name || '').trim();
    if (!name) throw new Error('Tournament name is required');
    if (name.length > MAX_NAME_LENGTH) throw new Error('Tournament name too long');

    return prisma.tournament.create({
      data: {
        ownerId: userId,
        name,
        joinCode: await uniqueJoinCode(),
        members: { create: { userId } },
      },
      select: TOURNAMENT_SELECT,
    });
  }

  /** Join a tournament by its 6-digit code. Idempotent. */
  static async joinByCode(userId: string, rawCode: string) {
    const code = String(rawCode || '').trim();
    if (!/^\d{6}$/.test(code)) throw new Error('Enter a valid 6-digit code');
    const t = await prisma.tournament.findUnique({ where: { joinCode: code }, select: { id: true } });
    if (!t) throw new Error('No tournament found for that code');
    await prisma.tournamentMember.upsert({
      where: { tournamentId_userId: { tournamentId: t.id, userId } },
      create: { tournamentId: t.id, userId },
      update: {},
    });
    return this.get(userId, t.id);
  }

  /** List tournaments the caller belongs to, newest first. */
  static async list(userId: string) {
    const tournaments = await prisma.tournament.findMany({
      where: { members: { some: { userId } } },
      orderBy: { createdAt: 'desc' },
      take: 100,
      select: { ...TOURNAMENT_SELECT, _count: { select: { members: true, arenas: true } } },
    });
    return {
      tournaments: tournaments.map(({ _count, ...t }) => ({ ...t, memberCount: _count.members, arenaCount: _count.arenas })),
    };
  }

  /** One tournament the caller belongs to, with its arenas + the aggregate leaderboard. */
  static async get(userId: string, id: string) {
    const tournament = await prisma.tournament.findFirst({
      where: { id, members: { some: { userId } } },
      select: {
        ...TOURNAMENT_SELECT,
        members: { select: MEMBER_SELECT, orderBy: { joinedAt: 'asc' } },
        arenas: {
          orderBy: { createdAt: 'asc' },
          select: { id: true, name: true, status: true, joinCode: true, platform: true, _count: { select: { members: true } } },
        },
      },
    });
    if (!tournament) throw new Error('Tournament not found');
    return { ...tournament, leaderboard: await this.leaderboard(id) };
  }

  /**
   * Aggregate leaderboard: total score/solved per user summed across every arena
   * in the tournament. One groupBy over ArenaMember, then hydrate the user rows.
   */
  static async leaderboard(tournamentId: string) {
    const arenas = await prisma.arena.findMany({ where: { tournamentId }, select: { id: true } });
    const arenaIds = arenas.map((a) => a.id);
    if (arenaIds.length === 0) return [];

    const grouped = await prisma.arenaMember.groupBy({
      by: ['userId'],
      where: { arenaId: { in: arenaIds } },
      _sum: { score: true, solved: true },
    });
    const users = await prisma.user.findMany({
      where: { id: { in: grouped.map((g) => g.userId) } },
      select: { id: true, handle: true, displayName: true, avatarUrl: true },
    });
    const byId = new Map(users.map((u) => [u.id, u]));

    return grouped
      .map((g) => ({
        ...(byId.get(g.userId) ?? { id: g.userId, handle: g.userId, displayName: null, avatarUrl: null }),
        score: g._sum.score ?? 0,
        solved: g._sum.solved ?? 0,
      }))
      .sort((a, b) => b.score - a.score || b.solved - a.solved);
  }

  /** Owner adds a new arena under the tournament (seeded like any arena). */
  static async addArena(userId: string, tournamentId: string, input: { name?: string; platform?: string; durationMin?: number }) {
    const owned = await prisma.tournament.findFirst({ where: { id: tournamentId, ownerId: userId }, select: { id: true } });
    if (!owned) throw new Error('Tournament not found');
    await ArenaService.create(userId, { ...input, tournamentId });
    return this.get(userId, tournamentId);
  }

  /** Delete a tournament (owner only). Arenas survive with tournamentId nulled (onDelete: SetNull). */
  static async remove(userId: string, id: string) {
    const owned = await prisma.tournament.findFirst({ where: { id, ownerId: userId }, select: { id: true } });
    if (!owned) throw new Error('Tournament not found');
    await prisma.tournament.delete({ where: { id } });
    return { deleted: true };
  }
}
