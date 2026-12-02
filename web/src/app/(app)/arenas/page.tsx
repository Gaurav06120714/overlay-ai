'use client';

import { useEffect, useRef, useState } from 'react';
import { PlatformChip } from '@/components/PlatformChip';
import { Skeleton, SkeletonPanel } from '@/components/Skeleton';
import {
  ApiArena,
  listArenas,
  getArena,
  createArena,
  joinArena,
  startArena,
  endArena,
  leaveArena,
  deleteArena,
} from '@/lib/arenaApi';
import {
  getSocket,
  resolveSocketOrigin,
  fetchSocketToken,
  type LeaderRow,
} from '@/lib/roomSocket';

/**
 * Flash Arenas — Phase 2 frontend (see docs/EXTENSION_MULTIPLAYER_PLAN.md).
 * Create an arena, invite by 6-digit code, watch a live board. You solve the
 * problems on the real platform page; the extension overlay (Step 3) reports
 * progress. Until the extension ships, the board still updates from the API.
 */

const PLATFORMS = [
  { code: 'cv', name: 'Mixed' },
  { code: 'lc', name: 'LeetCode' },
  { code: 'cf', name: 'Codeforces' },
  { code: 'cc', name: 'CodeChef' },
  { code: 'hr', name: 'HackerRank' },
];
// Short arena code → the PlatformChip's platform id (skip "cv"/mixed).
const CHIP_ID: Record<string, string> = { lc: 'leetcode', cf: 'codeforces', cc: 'codechef', hr: 'hackerrank' };

export default function ArenasPage() {
  const [arenas, setArenas] = useState<ApiArena[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<ApiArena | null>(null);
  const [board, setBoard] = useState<LeaderRow[]>([]);
  const [online, setOnline] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [timeLeft, setTimeLeft] = useState('');

  const [name, setName] = useState('');
  const [platform, setPlatform] = useState('lc');
  const [durationMin, setDurationMin] = useState(15);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);

  const [meId, setMeId] = useState<string | null>(null);
  const cleanupRef = useRef<() => void>(() => {});

  useEffect(() => {
    try {
      const stored = localStorage.getItem('user');
      if (stored) setMeId((JSON.parse(stored) as { id?: string }).id ?? null);
    } catch {
      /* ignore */
    }
    (async () => {
      try {
        setArenas(await listArenas());
      } catch {
        /* empty state covers it */
      } finally {
        setLoading(false);
      }
    })();
    return () => cleanupRef.current();
  }, []);

  // Timer tick for the selected arena
  useEffect(() => {
    if (!selected) {
      setTimeLeft('');
      return;
    }
    const tick = () => {
      if (selected.status === 'ended') {
        setTimeLeft('00m 00s');
        return;
      }
      if (selected.status === 'draft' || !selected.startedAt) {
        const dur = (selected.durationMin || 15) * 60;
        const m = Math.floor(dur / 60);
        const s = dur % 60;
        setTimeLeft(`${m.toString().padStart(2, '0')}m ${s.toString().padStart(2, '0')}s`);
        return;
      }
      const started = new Date(selected.startedAt).getTime();
      const durMs = (selected.durationMin || 15) * 60 * 1000;
      const rem = Math.max(0, started + durMs - Date.now());
      const totalSecs = Math.floor(rem / 1000);
      const m = Math.floor(totalSecs / 60);
      const s = totalSecs % 60;
      setTimeLeft(`${m.toString().padStart(2, '0')}m ${s.toString().padStart(2, '0')}s`);
    };
    tick(); // run immediately
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [selected]);

  // Open an arena: load full detail + subscribe to its live board over the socket.
  const openArena = async (id: string) => {
    setError('');
    cleanupRef.current(); // detach any previous arena's listeners
    try {
      const arena = await getArena(id);
      setSelected(arena);
      setBoard((arena.members || []).map((m) => ({ ...m.user, score: m.score, solved: m.solved })));

      const origin = await resolveSocketOrigin();
      const token = await fetchSocketToken();
      const s = getSocket(token, origin);
      const onBoard = (rows: LeaderRow[]) => setBoard(rows);
      const onPresence = (ids: string[]) => setOnline(ids);
      s.on('arena:board', onBoard);
      s.on('arena:presence', onPresence);
      s.emit('arena:join', id, (res: unknown) => {
        const r = res as { ok?: boolean; board?: LeaderRow[]; online?: string[]; error?: string };
        if (r?.ok) {
          if (r.board) setBoard(r.board);
          if (r.online) setOnline(r.online);
          
          window.dispatchEvent(new CustomEvent("Overlay:ContestJoined", {
            detail: {
              type: "arena",
              id: arena.id,
              joinCode: arena.joinCode,
              name: arena.name,
              startedAt: arena.startedAt,
              durationMin: arena.durationMin,
            }
          }));
        } else if (r?.error) {
          setError(r.error);
        }
      });
      cleanupRef.current = () => {
        s.off('arena:board', onBoard);
        s.off('arena:presence', onPresence);
      };
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const refreshList = async () => setArenas(await listArenas());

  const doCreate = async () => {
    if (!name.trim()) { setError('Give your arena a name.'); return; }
    setBusy(true); setError('');
    try {
      const arena = await createArena({ name: name.trim(), platform, durationMin });
      setName('');
      await refreshList();
      await openArena(arena.id);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const doJoin = async () => {
    if (!/^\d{6}$/.test(code.trim())) { setError('Enter a valid 6-digit code.'); return; }
    setBusy(true); setError('');
    try {
      const arena = await joinArena(code.trim());
      setCode('');
      await refreshList();
      await openArena(arena.id);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const doStart = async () => {
    if (!selected) return;
    try {
      const arena = await startArena(selected.id);
      setSelected(arena);
      
      window.dispatchEvent(new CustomEvent("Overlay:ContestJoined", {
        detail: {
          type: "arena",
          id: arena.id,
          joinCode: arena.joinCode,
          name: arena.name,
          startedAt: arena.startedAt,
          durationMin: arena.durationMin,
        }
      }));
      
      await refreshList();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const doEnd = async () => {
    if (!selected) return;
    try {
      const arena = await endArena(selected.id);
      setSelected(arena);
      window.dispatchEvent(new Event("Overlay:ContestLeft"));
      await refreshList();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const doLeaveOrDelete = async (isOwner: boolean) => {
    if (!selected) return;
    try {
      if (isOwner) await deleteArena(selected.id);
      else await leaveArena(selected.id);
      cleanupRef.current();
      setSelected(null);
      setBoard([]);
      window.dispatchEvent(new Event("Overlay:ContestLeft"));
      await refreshList();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  if (loading) {
    return (
      <div style={{ maxWidth: 940, margin: '40px auto', padding: '0 24px' }}>
        <Skeleton w={220} h={26} style={{ marginBottom: 20 }} />
        <div className="cv-two">
          <SkeletonPanel rows={3} />
          <SkeletonPanel rows={4} />
        </div>
      </div>
    );
  }

  const isOwner = !!selected && !!meId && selected.ownerId === meId;

  return (
    <div style={{ maxWidth: 940, margin: '40px auto', padding: '0 24px' }}>
      <h1 style={{ fontSize: 26, letterSpacing: '-.02em', margin: '8px 0 6px' }}>Flash Arenas</h1>
      <p style={{ color: 'var(--muted)', fontSize: 15, marginBottom: 20 }}>
        Race friends on problems <b>none of you have solved</b>. Create an arena, share the 6-digit code,
        then solve on the real platform — the live board updates as you go.
      </p>

      {/* CREATE + JOIN / ACTIVE BANNER */}
      {!selected ? (
        <div className="cv-top" style={{ marginBottom: 24 }}>
          <div className="panel">
            <h2 className="h" style={{ marginBottom: 12 }}>Create an arena</h2>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
              <div style={{ flex: '1 1 200px' }}>
                <label htmlFor="aName" style={lbl}>Name</label>
                <input id="aName" value={name} onChange={(e) => setName(e.target.value)} placeholder="Sunday DP sprint" style={inp} />
              </div>
              <div style={{ width: 130 }}>
                <label htmlFor="aPlat" style={lbl}>Platform</label>
                <select id="aPlat" value={platform} onChange={(e) => setPlatform(e.target.value)} style={inp}>
                  {PLATFORMS.map((p) => <option key={p.code} value={p.code}>{p.name}</option>)}
                </select>
              </div>
              <div style={{ width: 110 }}>
                <label htmlFor="aDur" style={lbl}>Minutes</label>
                <input id="aDur" type="number" min={5} max={60} value={durationMin}
                  onChange={(e) => setDurationMin(Math.max(5, Math.min(60, Number(e.target.value) || 15)))} style={inp} />
              </div>
              <button type="button" onClick={doCreate} disabled={busy} style={btn}>{busy ? '…' : 'Create'}</button>
            </div>
          </div>
          <div className="panel">
            <h2 className="h" style={{ marginBottom: 12 }}>Join by code</h2>
            <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="123456" inputMode="numeric" style={{ ...inp, fontFamily: 'var(--mono)', letterSpacing: 4, textAlign: 'center' }} />
            <button type="button" onClick={doJoin} disabled={busy} style={{ ...btn, width: '100%', marginTop: 10 }}>Join</button>
          </div>
        </div>
      ) : (
        <div className="panel" style={{ marginBottom: 24, display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 20, background: 'linear-gradient(135deg, rgba(43, 69, 212, 0.05), rgba(236, 72, 153, 0.05))', border: '1px solid rgba(43, 69, 212, 0.2)' }}>
          <div>
            <h2 style={{ fontSize: 24, letterSpacing: '-0.02em', margin: '0 0 12px 0' }}>{selected.name}</h2>
            <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
              <span style={{ fontFamily: 'var(--mono)', fontSize: 14, background: 'var(--paper)', border: '1px solid var(--border-2)', borderRadius: 8, padding: '6px 12px' }}>
                Code: <b>{selected.joinCode}</b>
              </span>
              <span style={{ fontSize: 13, color: 'var(--muted)', display: 'flex', alignItems: 'center', gap: 6 }}>
                <span style={{ width: 8, height: 8, borderRadius: 8, background: 'var(--brand)' }} />
                {online.length} online
              </span>
              <div style={{ display: 'flex', gap: 8, marginLeft: 8 }}>
                {selected.status === 'draft' && isOwner && (
                  <button type="button" onClick={doStart} style={btn}>Start Contest</button>
                )}
                {selected.status === 'live' && isOwner && (
                  <button type="button" onClick={doEnd} style={btn}>Finish Contest</button>
                )}
                <button type="button" onClick={() => doLeaveOrDelete(isOwner)} style={{ ...btn, background: 'transparent', color: 'var(--muted)', border: '1px solid var(--border-2)' }}>
                  {isOwner ? 'Delete Arena' : 'Leave Arena'}
                </button>
              </div>
            </div>
          </div>
          <div style={{ textAlign: 'right', minWidth: 140 }}>
             <div style={{ fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 1, color: 'var(--muted)', marginBottom: 4 }}>
               {selected.status === 'draft' ? 'Duration' : selected.status === 'ended' ? 'Ended' : 'Time Remaining'}
             </div>
             <div style={{ fontSize: 42, fontWeight: 800, fontFamily: 'var(--mono)', fontVariantNumeric: 'tabular-nums', color: selected.status === 'live' && (timeLeft.startsWith('00m') || timeLeft === '01m 00s') ? '#ef4444' : 'var(--brand)' }}>
               {timeLeft}
             </div>
          </div>
        </div>
      )}

      {error && <p style={{ color: 'var(--brand-d)', fontSize: 13, fontWeight: 600, marginBottom: 12 }}>{error}</p>}

      <div className="cv-two">
        {/* LIST */}
        <div className="panel">
          <h2 className="h" style={{ marginBottom: 12 }}>Your arenas</h2>
          {arenas.length === 0 ? (
            <div style={{ color: 'var(--faint)', fontSize: 14 }}>None yet — create one above.</div>
          ) : arenas.map((a) => (
            <button key={a.id} type="button" onClick={() => openArena(a.id)} style={{
              display: 'block', width: '100%', textAlign: 'left', padding: '10px 12px', marginBottom: 8,
              borderRadius: 10, border: '1px solid var(--border-2)', cursor: 'pointer', fontFamily: 'inherit',
              background: selected?.id === a.id ? 'rgba(43,69,212,.08)' : 'var(--paper)',
            }}>
              <div style={{ fontWeight: 600, fontSize: 14 }}>{a.name}</div>
              <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                {a.memberCount ?? a.members?.length ?? 1} in · {a.problemCount ?? a.problems?.length ?? 0} problems · {a.status}
              </div>
            </button>
          ))}
        </div>

        {/* DETAIL */}
        <div className="panel">
          {!selected ? (
            <div style={{ color: 'var(--faint)', fontSize: 14 }}>Select an arena to see its board and problems.</div>
          ) : (
            <>
              {selected.status === 'ended' && (
                <div style={{ padding: '10px 12px', marginBottom: 14, borderRadius: 10, background: 'rgba(232,162,0,.12)', border: '1px solid rgba(232,162,0,.4)', fontSize: 13, fontWeight: 600, color: '#a86a00' }}>
                  🏁 Arena finished — final results below.
                </div>
              )}

              {/* LIVE BOARD */}
              <h3 style={{ fontSize: 13, fontWeight: 700, textTransform: 'uppercase', color: 'var(--muted)', margin: '4px 0 8px' }}>
                {selected.status === 'ended' ? 'Final results' : 'Live board'}
              </h3>
              <div style={{ marginBottom: 18 }}>
                {board.length === 0 ? (
                  <div style={{ color: 'var(--faint)', fontSize: 13 }}>No scores yet.</div>
                ) : board.map((r, i) => (
                  <div key={r.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '7px 0', borderBottom: '1px solid var(--border-2)' }}>
                    <span style={{ width: 20, textAlign: 'center', fontFamily: 'var(--mono)', color: 'var(--faint)' }}>{i + 1}</span>
                    <span style={{ width: 8, height: 8, borderRadius: 8, background: online.includes(r.id) ? 'var(--brand)' : 'var(--border-2)' }} />
                    <span style={{ flex: 1, fontWeight: 600, fontSize: 14 }}>{r.displayName || r.handle}</span>
                    <span style={{ fontSize: 12, color: 'var(--muted)' }}>{r.solved} solved</span>
                    <span style={{ fontFamily: 'var(--mono)', fontWeight: 700, color: 'var(--brand-d)' }}>{r.score}</span>
                  </div>
                ))}
              </div>

              {/* PROBLEMS — solved on the real platform */}
              <h3 style={{ fontSize: 13, fontWeight: 700, textTransform: 'uppercase', color: 'var(--muted)', margin: '4px 0 8px' }}>Problems (solve on the platform)</h3>
              {(selected.problems || []).map((p, i) => (
                <div key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 0', borderBottom: '1px solid var(--border-2)' }}>
                  <span style={{ fontFamily: 'var(--mono)', color: 'var(--faint)', fontSize: 12 }}>Q{i + 1}</span>
                  {CHIP_ID[p.platform] && <PlatformChip platformId={CHIP_ID[p.platform]} size="sm" showName={false} variant="ghost" />}
                  <span style={{ flex: 1, fontSize: 14, fontWeight: 600 }}>{p.title}</span>
                  <span style={{ fontSize: 11, textTransform: 'uppercase', color: 'var(--faint)' }}>{p.difficulty}</span>
                  {p.url && (
                    <a href={p.url} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--brand-d)', fontWeight: 600, fontSize: 13 }}>
                      Open ↗
                    </a>
                  )}
                </div>
              ))}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

const lbl: React.CSSProperties = { display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 6 };
const inp: React.CSSProperties = {
  width: '100%', padding: '10px 12px', fontSize: 14, fontFamily: 'inherit',
  border: '1px solid var(--border-2)', borderRadius: 10, background: 'var(--paper)', color: 'var(--ink)',
};
const btn: React.CSSProperties = {
  padding: '10px 20px', fontSize: 14, fontWeight: 700, fontFamily: 'inherit', color: '#fff',
  background: 'var(--brand)', border: '2px solid var(--brand)', borderRadius: 10, cursor: 'pointer', whiteSpace: 'nowrap',
};
