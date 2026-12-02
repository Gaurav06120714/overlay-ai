/*
 * Full single-elim progression + transactional advancement, against local
 * Postgres (self-skips without a DB). Realtime emits are no-ops.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import net from 'net';
import type { PrismaClient } from '@prisma/client';

function tcpReachable(host = '127.0.0.1', port = 5432, timeout = 500): Promise<boolean> {
  return new Promise((resolve) => {
    const s = new net.Socket();
    s.setTimeout(timeout);
    s.once('connect', () => { s.destroy(); resolve(true); });
    s.once('timeout', () => { s.destroy(); resolve(false); });
    s.once('error', () => resolve(false));
    s.connect(port, host);
  });
}

let ready = false;
let prisma: PrismaClient;
let svc: typeof import('../tournament-bracket.service');
const T_IDS: string[] = [];
const USER_IDS: string[] = [];
const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL || 'postgresql://overlay:overlay@localhost:5432/overlay';
let codeSeq = 200000;

beforeAll(async () => {
  if (!(await tcpReachable())) return;
  ready = true;
  process.env.DATABASE_URL = TEST_DATABASE_URL;
  prisma = (await import('../../../lib/prisma')).default;
  svc = await import('../tournament-bracket.service');
});

afterAll(async () => {
  if (!ready) return;
  for (const id of T_IDS) await prisma.tournament.delete({ where: { id } }).catch(() => {});
  for (const id of USER_IDS) await prisma.user.delete({ where: { id } }).catch(() => {});
});

async function mkTournament(nPlayers: number, ratings?: number[]) {
  const owner = await prisma.user.create({ data: { handle: `to_${Math.random().toString(36).slice(2, 8)}` }, select: { id: true } });
  USER_IDS.push(owner.id);
  const players = [];
  for (let i = 0; i < nPlayers; i++) {
    const u = await prisma.user.create({ data: { handle: `tp_${Math.random().toString(36).slice(2, 8)}`, rating: ratings?.[i] ?? 1500 }, select: { id: true } });
    USER_IDS.push(u.id);
    players.push(u.id);
  }
  const t = await prisma.tournament.create({
    data: { ownerId: owner.id, name: 'T', joinCode: String(codeSeq++), members: { create: players.map((userId) => ({ userId })) } },
    select: { id: true },
  });
  T_IDS.push(t.id);
  return { tournamentId: t.id, ownerId: owner.id, players };
}

describe('TournamentBracketService', () => {
  it('runs a 4-player bracket to a champion via reported results', async () => {
    if (!ready) { expect(true).toBe(true); return; }
    // ratings so seeds are p0>p1>p2>p3 → seed1=p0.
    const { tournamentId, ownerId, players } = await mkTournament(4, [1800, 1700, 1600, 1500]);
    await svc.TournamentBracketService.start(ownerId, tournamentId);

    let bracket = await svc.TournamentBracketService.getBracket(tournamentId);
    expect(bracket.status).toBe('in_progress');
    expect(bracket.rounds).toHaveLength(2);
    const r0 = bracket.rounds[0].matches;
    expect(r0).toHaveLength(2);
    r0.forEach((m) => expect(m.status).toBe('ready')); // no byes at 4 players

    // Report semifinal winners (top seeds win).
    await svc.TournamentBracketService.report(ownerId, tournamentId, r0[0].id, r0[0].player1!.id);
    await svc.TournamentBracketService.report(ownerId, tournamentId, r0[1].id, r0[1].player1!.id);

    bracket = await svc.TournamentBracketService.getBracket(tournamentId);
    const final = bracket.rounds[1].matches[0];
    expect(final.player1).toBeTruthy();
    expect(final.player2).toBeTruthy();
    expect(final.status).toBe('ready');

    // Report the final.
    const finalWinner = final.player1!.id;
    const res = await svc.TournamentBracketService.report(ownerId, tournamentId, final.id, finalWinner);
    expect(res.champion).toBe(finalWinner);
    bracket = await svc.TournamentBracketService.getBracket(tournamentId);
    expect(bracket.status).toBe('finished');
    expect(bracket.champion?.id).toBe(finalWinner);
    expect(players).toContain(finalWinner);
  });

  it('auto-advances byes for a 3-player bracket', async () => {
    if (!ready) { expect(true).toBe(true); return; }
    const { tournamentId, ownerId } = await mkTournament(3, [1800, 1600, 1500]);
    await svc.TournamentBracketService.start(ownerId, tournamentId);
    const bracket = await svc.TournamentBracketService.getBracket(tournamentId);
    // Top seed had a bye → already sitting in the final.
    const final = bracket.rounds[1].matches[0];
    expect(final.player1 || final.player2).toBeTruthy(); // one slot filled by the bye winner
  });

  it('is idempotent + no double-advance on a repeated / conflicting report', async () => {
    if (!ready) { expect(true).toBe(true); return; }
    const { tournamentId, ownerId } = await mkTournament(4, [1800, 1700, 1600, 1500]);
    await svc.TournamentBracketService.start(ownerId, tournamentId);
    const bracket = await svc.TournamentBracketService.getBracket(tournamentId);
    const m = bracket.rounds[0].matches[0];
    const p1 = m.player1!.id;
    const p2 = m.player2!.id;

    const first = await svc.TournamentBracketService.reportWinner(tournamentId, m.id, p1);
    expect(first.advanced).toBe(true);
    // Second report (even naming the OTHER player) must be a no-op — winner already latched.
    const second = await svc.TournamentBracketService.reportWinner(tournamentId, m.id, p2);
    expect(second.advanced).toBe(false);

    // The next-round slot holds p1 exactly once.
    const after = await svc.TournamentBracketService.getBracket(tournamentId);
    const final = after.rounds[1].matches[0];
    const filled = [final.player1?.id, final.player2?.id].filter(Boolean);
    expect(filled.filter((x) => x === p1)).toHaveLength(1);
    expect(filled).not.toContain(p2);
  });
});
