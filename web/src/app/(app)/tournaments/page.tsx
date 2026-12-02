'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Skeleton, SkeletonPanel } from '@/components/Skeleton';
import {
  ApiTournament,
  listTournaments,
  getTournament,
  createTournament,
  joinTournament,
  addTournamentArena,
  deleteTournament,
} from '@/lib/tournamentApi';

/**
 * Tournaments / Club mode — Phase 4 frontend.
 * A tournament groups several arenas under one join code; its leaderboard
 * aggregates each player's total score across all of the tournament's arenas.
 */
export default function TournamentsPage() {
  const [tournaments, setTournaments] = useState<ApiTournament[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<ApiTournament | null>(null);
  const [meId, setMeId] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [arenaName, setArenaName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    try {
      const s = localStorage.getItem('user');
      if (s) setMeId((JSON.parse(s) as { id?: string }).id ?? null);
    } catch { /* ignore */ }
    (async () => {
      try { setTournaments(await listTournaments()); } catch { /* empty state */ }
      finally { setLoading(false); }
    })();
  }, []);

  const refresh = async () => setTournaments(await listTournaments());

  const open = async (id: string) => {
    setError('');
    try { setSelected(await getTournament(id)); }
    catch (e) { setError((e as Error).message); }
  };

  const doCreate = async () => {
    if (!name.trim()) { setError('Name your tournament.'); return; }
    setBusy(true); setError('');
    try {
      const t = await createTournament(name.trim());
      setName(''); await refresh(); await open(t.id);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };

  const doJoin = async () => {
    if (!/^\d{6}$/.test(code.trim())) { setError('Enter a valid 6-digit code.'); return; }
    setBusy(true); setError('');
    try {
      const t = await joinTournament(code.trim());
      setCode(''); await refresh(); await open(t.id);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };

  const doAddArena = async () => {
    if (!selected || !arenaName.trim()) { setError('Name the arena.'); return; }
    setBusy(true); setError('');
    try {
      const t = await addTournamentArena(selected.id, { name: arenaName.trim(), platform: 'lc', durationMin: 15 });
      setArenaName(''); setSelected(t); await refresh();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };

  const doDelete = async () => {
    if (!selected) return;
    try { await deleteTournament(selected.id); setSelected(null); await refresh(); }
    catch (e) { setError((e as Error).message); }
  };

  if (loading) return (
    <div style={{ maxWidth: 940, margin: '40px auto', padding: '0 24px' }}>
      <Skeleton w={220} h={26} style={{ marginBottom: 20 }} />
      <div className="cv-two">
        <SkeletonPanel rows={3} />
        <SkeletonPanel rows={4} />
      </div>
    </div>
  );

  const isOwner = !!selected && selected.ownerId === meId;

  return (
    <div style={{ maxWidth: 940, margin: '40px auto', padding: '0 24px' }}>
      <h1 style={{ fontSize: 26, letterSpacing: '-.02em', margin: '8px 0 6px' }}>Tournaments</h1>
      <p style={{ color: 'var(--muted)', fontSize: 15, marginBottom: 20 }}>
        Run a multi-arena tournament for your club — one join code, one <b>aggregate leaderboard</b> across every arena.
      </p>

      <div className="cv-top" style={{ marginBottom: 24 }}>
        <div className="panel">
          <h2 className="h" style={{ marginBottom: 12 }}>Create a tournament</h2>
          <div style={{ display: 'flex', gap: 10 }}>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="ASCEND Weekly Cup" style={{ ...inp, flex: 1 }} />
            <button type="button" onClick={doCreate} disabled={busy} style={btn}>Create</button>
          </div>
        </div>
        <div className="panel">
          <h2 className="h" style={{ marginBottom: 12 }}>Join by code</h2>
          <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="123456"
            inputMode="numeric" style={{ ...inp, fontFamily: 'var(--mono)', letterSpacing: 4, textAlign: 'center' }} />
          <button type="button" onClick={doJoin} disabled={busy} style={{ ...btn, width: '100%', marginTop: 10 }}>Join</button>
        </div>
      </div>

      {error && <p style={{ color: 'var(--brand-d)', fontSize: 13, fontWeight: 600, marginBottom: 12 }}>{error}</p>}

      <div className="cv-two">
        <div className="panel">
          <h2 className="h" style={{ marginBottom: 12 }}>Your tournaments</h2>
          {tournaments.length === 0 ? (
            <div style={{ color: 'var(--faint)', fontSize: 14 }}>None yet — create one above.</div>
          ) : tournaments.map((t) => (
            <button key={t.id} type="button" onClick={() => open(t.id)} style={{
              display: 'block', width: '100%', textAlign: 'left', padding: '10px 12px', marginBottom: 8, borderRadius: 10,
              border: '1px solid var(--border-2)', cursor: 'pointer', fontFamily: 'inherit',
              background: selected?.id === t.id ? 'rgba(43,69,212,.08)' : 'var(--paper)',
            }}>
              <div style={{ fontWeight: 600, fontSize: 14 }}>{t.name}</div>
              <div style={{ fontSize: 12, color: 'var(--muted)' }}>{t.memberCount ?? 1} in · {t.arenaCount ?? 0} arenas</div>
            </button>
          ))}
        </div>

        <div className="panel">
          {!selected ? (
            <div style={{ color: 'var(--faint)', fontSize: 14 }}>Select a tournament to see its leaderboard and arenas.</div>
          ) : (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 14 }}>
                <h2 className="h" style={{ margin: 0 }}>{selected.name}</h2>
                <span style={{ fontFamily: 'var(--mono)', fontSize: 13, background: 'var(--paper)', border: '1px solid var(--border-2)', borderRadius: 8, padding: '4px 10px' }}>
                  Code: <b>{selected.joinCode}</b>
                </span>
              </div>

              {/* AGGREGATE LEADERBOARD */}
              <h3 style={{ fontSize: 13, fontWeight: 700, textTransform: 'uppercase', color: 'var(--muted)', margin: '4px 0 8px' }}>Overall leaderboard</h3>
              <div style={{ marginBottom: 18 }}>
                {(selected.leaderboard || []).length === 0 ? (
                  <div style={{ color: 'var(--faint)', fontSize: 13 }}>No scores yet — play the arenas below.</div>
                ) : selected.leaderboard!.map((r, i) => (
                  <div key={r.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '7px 0', borderBottom: '1px solid var(--border-2)' }}>
                    <span style={{ width: 20, textAlign: 'center', fontFamily: 'var(--mono)', color: 'var(--faint)' }}>{i + 1}</span>
                    <span style={{ flex: 1, fontWeight: 600, fontSize: 14 }}>{r.displayName || r.handle}</span>
                    <span style={{ fontSize: 12, color: 'var(--muted)' }}>{r.solved} solved</span>
                    <span style={{ fontFamily: 'var(--mono)', fontWeight: 700, color: 'var(--brand-d)' }}>{r.score}</span>
                  </div>
                ))}
              </div>

              {/* ARENAS */}
              <h3 style={{ fontSize: 13, fontWeight: 700, textTransform: 'uppercase', color: 'var(--muted)', margin: '4px 0 8px' }}>Arenas</h3>
              {(selected.arenas || []).map((a) => (
                <div key={a.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0', borderBottom: '1px solid var(--border-2)' }}>
                  <span style={{ flex: 1, fontSize: 14, fontWeight: 600 }}>{a.name}</span>
                  <span style={{ fontSize: 11, textTransform: 'uppercase', color: 'var(--faint)' }}>{a.status}</span>
                  <Link href="/arenas" style={{ color: 'var(--brand-d)', fontWeight: 600, fontSize: 13 }}>Open ↗</Link>
                </div>
              ))}
              {(selected.arenas || []).length === 0 && (
                <div style={{ color: 'var(--faint)', fontSize: 13, padding: '6px 0' }}>No arenas yet.</div>
              )}

              {isOwner && (
                <div style={{ display: 'flex', gap: 8, marginTop: 16 }}>
                  <input value={arenaName} onChange={(e) => setArenaName(e.target.value)} placeholder="New arena name" style={{ ...inp, flex: 1 }} />
                  <button type="button" onClick={doAddArena} disabled={busy} style={btn}>Add arena</button>
                  <button type="button" onClick={doDelete} style={{ ...btn, background: 'var(--paper)', color: 'var(--muted)', border: '1px solid var(--border-2)' }}>Delete</button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

const inp: React.CSSProperties = {
  width: '100%', padding: '10px 12px', fontSize: 14, fontFamily: 'inherit',
  border: '1px solid var(--border-2)', borderRadius: 10, background: 'var(--paper)', color: 'var(--ink)',
};
const btn: React.CSSProperties = {
  padding: '10px 20px', fontSize: 14, fontWeight: 700, fontFamily: 'inherit', color: '#fff',
  background: 'var(--brand)', border: '2px solid var(--brand)', borderRadius: 10, cursor: 'pointer', whiteSpace: 'nowrap',
};
