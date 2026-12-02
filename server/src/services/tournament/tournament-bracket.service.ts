/*
 * Single-elimination tournament engine (Phase 7).
 *
 * start()        — seed participants (by rating), generate + persist the bracket,
 *                  auto-advance byes.
 * reportWinner() — transactional, guarded advancement: the winner of one match
 *                  is placed into its structural next slot. A conditional
 *                  updateMany on winnerId is the latch, so two concurrent reports
 *                  can never advance the same player twice (spec #24), and a retry
 *                  is a no-op (idempotent).
 * getBracket()   — rounds → matches with player info, for the live view.
 */
import prisma from '../../lib/prisma';
import { generateSingleElim, nextSlot } from './bracket';
import { emitToRoom } from '../../realtime/io';

export class TournamentBracketService {
  /** Seed + generate the bracket and move the tournament to in_progress. Owner only. */
  static async start(userId: string, tournamentId: string) {
    const tournament = await prisma.tournament.findUnique({
      where: { id: tournamentId },
      select: { id: true, ownerId: true, status: true, members: { select: { userId: true, user: { select: { rating: true } } } } },
    });
    if (!tournament) throw new Error('Tournament not found');
    if (tournament.ownerId !== userId) throw new Error('Only the owner can start this tournament');
    if (tournament.status === 'in_progress' || tournament.status === 'finished') throw new Error('Tournament already started');
    if (tournament.members.length < 2) throw new Error('Need at least two participants');

    // Seed strongest-first (highest rating = seed 1), stable by userId.
    const seeded = [...tournament.members]
      .sort((a, b) => (b.user.rating - a.user.rating) || (a.userId < b.userId ? -1 : 1))
      .map((m) => m.userId);

    const bracket = generateSingleElim(seeded);

    await prisma.$transaction(async (tx) => {
      await tx.tournament.update({
        where: { id: tournamentId },
        data: { status: 'in_progress', size: bracket.size, startedAt: new Date() },
      });
      // Record seeds on members.
      for (let i = 0; i < seeded.length; i++) {
        await tx.tournamentMember.updateMany({ where: { tournamentId, userId: seeded[i] }, data: { seed: i + 1 } });
      }
      await tx.tournamentMatch.createMany({
        data: bracket.matches.map((m) => ({
          tournamentId,
          roundIndex: m.roundIndex,
          position: m.position,
          player1Id: m.player1Id,
          player2Id: m.player2Id,
          status: matchStatus(m.player1Id, m.player2Id),
        })),
      });
    });

    // Auto-advance byes (round 0 matches with a single player).
    const round0 = await prisma.tournamentMatch.findMany({
      where: { tournamentId, roundIndex: 0 },
      select: { id: true, player1Id: true, player2Id: true },
    });
    for (const m of round0) {
      const solo = m.player1Id && !m.player2Id ? m.player1Id : !m.player1Id && m.player2Id ? m.player2Id : null;
      if (solo) await this.reportWinner(tournamentId, m.id, solo, { bye: true });
    }

    emitToRoom(roomKey(tournamentId), 'tournament:bracket', await this.getBracket(tournamentId));
    return this.getBracket(tournamentId);
  }

  /**
   * Record a match winner and advance them. Transactional + idempotent.
   * `winnerId` must be one of the match's players.
   */
  static async reportWinner(
    tournamentId: string,
    matchId: string,
    winnerId: string,
    opts: { bye?: boolean } = {},
  ): Promise<{ advanced: boolean; champion?: string }> {
    const result = await prisma.$transaction(async (tx) => {
      const match = await tx.tournamentMatch.findUnique({
        where: { id: matchId },
        select: { id: true, tournamentId: true, roundIndex: true, position: true, player1Id: true, player2Id: true, winnerId: true },
      });
      if (!match || match.tournamentId !== tournamentId) throw new Error('Match not found');
      if (!opts.bye && winnerId !== match.player1Id && winnerId !== match.player2Id) {
        throw new Error('Winner must be a player in the match');
      }

      // Latch: only the first report that flips winnerId from null wins the race.
      const claimed = await tx.tournamentMatch.updateMany({
        where: { id: matchId, winnerId: null },
        data: { winnerId, status: opts.bye ? 'bye' : 'finished', endedAt: new Date() },
      });
      if (claimed.count === 0) return { advanced: false }; // already decided (idempotent)

      const tournament = await tx.tournament.findUnique({ where: { id: tournamentId }, select: { size: true } });
      const rounds = tournament?.size ? Math.round(Math.log2(tournament.size)) : 0;
      const next = nextSlot(match.roundIndex, match.position);

      if (next.roundIndex >= rounds) {
        // Final decided → champion.
        await tx.tournament.update({ where: { id: tournamentId }, data: { status: 'finished', finishedAt: new Date(), championId: winnerId } });
        return { advanced: true, champion: winnerId };
      }

      // Place the winner into the next match's slot (guarded so a retry can't overwrite).
      const slotField = next.slot === 1 ? 'player1Id' : 'player2Id';
      await tx.tournamentMatch.updateMany({
        where: { tournamentId, roundIndex: next.roundIndex, position: next.position, [slotField]: null },
        data: { [slotField]: winnerId },
      });
      // Mark the next match ready once both slots are filled.
      const nextMatch = await tx.tournamentMatch.findFirst({
        where: { tournamentId, roundIndex: next.roundIndex, position: next.position },
        select: { id: true, player1Id: true, player2Id: true },
      });
      if (nextMatch?.player1Id && nextMatch.player2Id) {
        await tx.tournamentMatch.update({ where: { id: nextMatch.id }, data: { status: 'ready' } });
      }
      return { advanced: true };
    });

    if (result.advanced && !opts.bye) {
      emitToRoom(roomKey(tournamentId), 'tournament:match_updated', { matchId, winnerId });
      emitToRoom(roomKey(tournamentId), 'tournament:bracket', await this.getBracket(tournamentId));
    }
    return result;
  }

  /** Owner (or the match's players) reports the result of a match. */
  static async report(userId: string, tournamentId: string, matchId: string, winnerId: string) {
    const t = await prisma.tournament.findUnique({ where: { id: tournamentId }, select: { ownerId: true } });
    if (!t) throw new Error('Tournament not found');
    const match = await prisma.tournamentMatch.findUnique({ where: { id: matchId }, select: { player1Id: true, player2Id: true } });
    const isPlayer = match && (userId === match.player1Id || userId === match.player2Id);
    if (t.ownerId !== userId && !isPlayer) throw new Error('Not allowed to report this match');
    return this.reportWinner(tournamentId, matchId, winnerId);
  }

  /** Live bracket: rounds → matches with player info + status + champion. */
  static async getBracket(tournamentId: string) {
    const [tournament, matches] = await Promise.all([
      prisma.tournament.findUnique({ where: { id: tournamentId }, select: { id: true, name: true, status: true, size: true, championId: true } }),
      prisma.tournamentMatch.findMany({ where: { tournamentId }, orderBy: [{ roundIndex: 'asc' }, { position: 'asc' }] }),
    ]);
    if (!tournament) throw new Error('Tournament not found');

    const playerIds = [...new Set(matches.flatMap((m) => [m.player1Id, m.player2Id, m.winnerId]).filter((x): x is string => !!x))];
    const users = await prisma.user.findMany({ where: { id: { in: playerIds } }, select: { id: true, handle: true, displayName: true, avatarUrl: true } });
    const userById = new Map(users.map((u) => [u.id, u]));

    const roundsMap = new Map<number, typeof matches>();
    for (const m of matches) {
      if (!roundsMap.has(m.roundIndex)) roundsMap.set(m.roundIndex, []);
      roundsMap.get(m.roundIndex)!.push(m);
    }
    const rounds = [...roundsMap.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([roundIndex, ms]) => ({
        roundIndex,
        matches: ms.map((m) => ({
          id: m.id,
          position: m.position,
          status: m.status,
          player1: m.player1Id ? userById.get(m.player1Id) ?? null : null,
          player2: m.player2Id ? userById.get(m.player2Id) ?? null : null,
          winnerId: m.winnerId,
          arenaId: m.arenaId,
        })),
      }));

    return {
      id: tournament.id,
      name: tournament.name,
      status: tournament.status,
      size: tournament.size,
      champion: tournament.championId ? userById.get(tournament.championId) ?? null : null,
      rounds,
    };
  }
}

function matchStatus(p1: string | null, p2: string | null): string {
  if (p1 && p2) return 'ready';
  if (p1 || p2) return 'bye'; // single player → auto-advanced during start
  return 'pending';
}

function roomKey(tournamentId: string): string {
  return `tournament:${tournamentId}`;
}
