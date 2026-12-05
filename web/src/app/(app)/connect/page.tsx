'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { PlatformChip } from '@/components/PlatformChip';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { apiFetch } from "@/utils/api";
import { track } from "@/lib/analytics";

interface ExistingConnection {
  platform: string;
  username: string;
  syncEnabled: boolean;
  tokenStatus: string;
}

/** The username from what was typed: "@name", "name" or a pasted profile link such as leetcode.com/u/name/. */
function handleOf(typed: string): string {
  const t = typed.trim().replace(/^@/, '');
  const m = t.match(/^(?:https?:\/\/)?(?:www\.)?(?:leetcode\.com\/(?:u\/)?|codeforces\.com\/profile\/|codechef\.com\/users\/|hackerrank\.com\/(?:profile\/)?)([^/?#\s]+)/i);
  return m ? decodeURIComponent(m[1]) : t;
}

export default function ConnectPage() {
  const router = useRouter();
  
  const [selectedPlatforms, setSelectedPlatforms] = useState<Set<string>>(new Set());
  const [usernames, setUsernames] = useState<Record<string, string>>({
    leetcode: '',
    codeforces: '',
    codechef: '',
    hackerrank: '',
  });
  const [sessionTokens, setSessionTokens] = useState<Record<string, string>>({
    leetcode: '',
    codeforces: '',
    codechef: '',
    hackerrank: '',
  });

  const [existingConnections, setExistingConnections] = useState<ExistingConnection[]>([]);
  const [isLoadingConnections, setIsLoadingConnections] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [disconnecting, setDisconnecting] = useState<string | null>(null);
  const [pendingDisconnect, setPendingDisconnect] = useState<string | null>(null);
  const [acceptedTerms, setAcceptedTerms] = useState(false);

  const platforms = [
    { id: 'leetcode', name: 'LeetCode', url: 'leetcode.com/u/…' },
    { id: 'codeforces', name: 'Codeforces', url: 'codeforces.com/profile/…' },
    { id: 'codechef', name: 'CodeChef', url: 'codechef.com/users/…' },
    { id: 'hackerrank', name: 'HackerRank', url: 'hackerrank.com/…' },
  ];

  const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api';

  // The connected platforms, from the server. If this fails we say so, instead of showing every
  // platform as unconnected (which invited people to "connect" ones they already had).
  const fetchConnections = async () => {
    try {
      const res = await apiFetch(`${API_URL}/platforms`, { credentials: 'include' });
      if (!res.ok) throw new Error(String(res.status));
      const data = await res.json();
      setExistingConnections(data.connections || data || []);
      setLoadFailed(false);
    } catch (err) {
      console.error('Failed to load existing connections', err);
      setLoadFailed(true);
    } finally {
      setIsLoadingConnections(false);
    }
  };

  useEffect(() => { fetchConnections(); }, [API_URL]);

  const connectedPlatformIds = new Set(existingConnections.map(c => c.platform));

  // Only show unconnected platforms for new connections
  const unconnectedPlatforms = platforms.filter(p => !connectedPlatformIds.has(p.id));

  const togglePlatform = (id: string) => {
    setSelectedPlatforms(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleConnect = async () => {
    if (selectedPlatforms.size === 0) {
      setError('Please select at least one platform.');
      return;
    }

    if (!acceptedTerms) {
      setError('Please agree to the Terms of Service and Privacy Policy before connecting.');
      return;
    }

    // Check every username first, and say which one is wrong under its own box.
    const handles: Record<string, string> = {};
    const problems: Record<string, string> = {};
    for (const platformId of selectedPlatforms) {
      const handle = handleOf(usernames[platformId] ?? '');
      if (!handle) problems[platformId] = 'Enter your username.';
      else if (/\s/.test(handle)) problems[platformId] = 'Usernames have no spaces. Copy it from your profile link.';
      else handles[platformId] = handle;
    }
    setFieldErrors(problems);
    if (Object.keys(problems).length) { setError(''); return; }

    setIsSubmitting(true);
    setError('');
    setSuccess('');

    // Connect each platform on its own: one wrong username no longer stops the others.
    const connected: string[] = [];
    const failed: Record<string, string> = {};
    for (const platform of selectedPlatforms) {
      try {
        const res = await apiFetch(`${API_URL}/platforms/connect`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ platform, username: handles[platform], sessionToken: sessionTokens[platform].trim() || undefined }),
        });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          failed[platform] = data.error || 'Could not connect. Try again.';
        } else connected.push(platform);
      } catch {
        failed[platform] = 'Could not reach the server. Try again.';
      }
    }

    await fetchConnections();
    setSelectedPlatforms(new Set(Object.keys(failed)));
    setFieldErrors(failed);
    setIsSubmitting(false);

    const names = (ids: string[]) => ids.map(id => platforms.find(p => p.id === id)?.name ?? id).join(', ');
    if (connected.length) track("connect_platform"); // funnel: user connected a platform
    if (Object.keys(failed).length) {
      if (connected.length) setSuccess(`Connected ${names(connected)}.`);
      setError(`${names(Object.keys(failed))} didn't connect. Fix the username below and try again.`);
      return;
    }
    setSuccess(`Connected ${names(connected)}! Taking you to your dashboard...`);
    setTimeout(() => router.push('/dashboard'), 1500);
  };

  const handleDisconnect = async (platform: string) => {
    setPendingDisconnect(null);

    try {
      setDisconnecting(platform);

      const res = await apiFetch(`${API_URL}/platforms/${platform}`, {
        method: 'DELETE',
        credentials: 'include'
      });

      if (!res.ok) throw new Error('Failed to disconnect');

      // Remove from existing connections
      setExistingConnections(prev => prev.filter(c => c.platform !== platform));
      setSuccess(`${platforms.find(p => p.id === platform)?.name} disconnected.`);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setDisconnecting(null);
    }
  };

  if (isLoadingConnections) {
    return <div style={{ padding: 40, textAlign: 'center', color: 'var(--faint)' }}>Loading your connections...</div>;
  }

  return (
    <div style={{ maxWidth: 680, margin: '40px auto', padding: '0 24px' }}>
      <h1 style={{ fontSize: 26, letterSpacing: '-.02em', margin: '8px 0 6px' }}>Connect your platforms</h1>
      <p style={{ color: 'var(--muted)', fontSize: 15, marginBottom: 24 }}>
        Link your competitive-programming profiles. We pull your public stats instantly — no passwords needed.
      </p>

      {loadFailed && (
        <div className="panel" role="alert" style={{ marginBottom: 24, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <span style={{ fontSize: 14 }}>Couldn&apos;t load the platforms you&apos;ve already connected.</span>
          <button type="button" onClick={() => { setIsLoadingConnections(true); fetchConnections(); }}
            style={{ padding: '8px 14px', fontSize: 13, fontWeight: 600, fontFamily: 'inherit', border: '1px solid var(--border-2)', borderRadius: 8, background: 'var(--card)', cursor: 'pointer' }}>
            Try again
          </button>
        </div>
      )}

      {/* ─── EXISTING CONNECTIONS ─── */}
      {existingConnections.length > 0 && (
        <div className="panel" style={{ marginBottom: 24 }}>
          <h2 className="h" style={{ marginBottom: 16 }}>
            <svg className="ico sm" aria-hidden="true"><use href="#ic-check"/></svg>
            Connected platforms
          </h2>

          {existingConnections.map(conn => {
            const p = platforms.find(pl => pl.id === conn.platform);
            if (!p) return null;

            return (
              <div
                key={conn.platform}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '14px 16px',
                  border: '1px solid var(--border-2)',
                  borderRadius: 12,
                  background: 'var(--paper)',
                  marginBottom: 10,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <PlatformChip platformId={conn.platform} size="md" showName={false} variant="ghost" />
                  <div>
                    <div style={{ fontWeight: 600, fontSize: 14 }}>{p.name}</div>
                    <div style={{ fontSize: 13, color: 'var(--muted)', fontFamily: 'var(--mono)' }}>@{conn.username}</div>
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span style={{
                    fontSize: 11,
                    fontWeight: 600,
                    padding: '3px 10px',
                    borderRadius: 20,
                    background: 'rgba(26, 162, 96, 0.1)',
                    color: 'var(--brand)',
                  }}>
                    Connected
                  </span>
                  <button
                    type="button"
                    onClick={() => setPendingDisconnect(conn.platform)}
                    disabled={disconnecting === conn.platform}
                    style={{
                      fontSize: 12,
                      color: 'var(--muted)',
                      background: 'none',
                      border: '1px solid var(--border-2)',
                      borderRadius: 8,
                      padding: '4px 10px',
                      cursor: 'pointer',
                      fontFamily: 'inherit',
                    }}
                  >
                    {disconnecting === conn.platform ? '...' : 'Disconnect'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ─── ADD NEW CONNECTIONS ─── */}
      {loadFailed ? null : unconnectedPlatforms.length > 0 ? (
        <div className="panel">
          <h2 className="h" style={{ marginBottom: 16 }}>
            {existingConnections.length > 0 ? 'Add more platforms' : 'Select platforms to connect'}
          </h2>

          {/* Platform selector cards */}
          <div className="plats">
            {unconnectedPlatforms.map(p => (
              <button
                key={p.id}
                className={`pcard ${selectedPlatforms.has(p.id) ? 'sel' : ''}`}
                type="button"
                onClick={() => togglePlatform(p.id)}
              >
                <PlatformChip platformId={p.id} size="lg" showName={false} variant="ghost" />
                <div>
                  <div className="nm">{p.name}</div>
                  <div className="m">{p.url}</div>
                </div>
              </button>
            ))}
          </div>

          {/* Username inputs for each selected platform */}
          {Array.from(selectedPlatforms).map(platformId => {
            const p = platforms.find(p => p.id === platformId)!;
            return (
              <div key={p.id} style={{ marginTop: 20, padding: 16, border: '1px solid var(--border-2)', borderRadius: 12, background: 'var(--paper)' }}>
                <label htmlFor={`uname-${p.id}`} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 600, marginBottom: 8 }}>
                  <PlatformChip platformId={p.id} size="sm" showName={false} variant="ghost" />
                  Your {p.name} username
                </label>
                <div className="inwrap">
                  <span className="pfx">@</span>
                  <input 
                    id={`uname-${p.id}`}
                    type="text" 
                    placeholder="e.g. yourhandle"
                    autoComplete="off" 
                    value={usernames[p.id]}
                    aria-invalid={!!fieldErrors[p.id]}
                    aria-describedby={fieldErrors[p.id] ? `err-${p.id}` : undefined}
                    onChange={(e) => {
                      setUsernames(prev => ({ ...prev, [p.id]: e.target.value }));
                      setFieldErrors(prev => { const { [p.id]: _, ...rest } = prev; return rest; });
                    }}
                  />
                </div>
                {fieldErrors[p.id] && (
                  <div id={`err-${p.id}`} role="alert" style={{ marginTop: 8, fontSize: 13, fontWeight: 600, color: '#B42318' }}>
                    {fieldErrors[p.id]}
                  </div>
                )}
                <div style={{ fontSize: 12, color: 'var(--faint)', marginTop: 6 }}>
                  The name in your profile link, {p.url.replace('…', 'yourname')}. You can paste the whole link.
                </div>

                {p.id === 'leetcode' && (
                  <div style={{ marginTop: 16 }}>
                    <label htmlFor={`token-${p.id}`} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 600, marginBottom: 8 }}>
                      Session Cookie (optional, enables code sync)
                    </label>
                    <div className="inwrap">
                      <span className="pfx">LEETCODE_SESSION=</span>
                      <input 
                        id={`token-${p.id}`}
                        type="password" 
                        placeholder="Paste cookie value here"
                        autoComplete="off" 
                        value={sessionTokens[p.id]}
                        onChange={(e) => setSessionTokens(prev => ({ ...prev, [p.id]: e.target.value }))}
                      />
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--faint)', marginTop: 8 }}>
                      Required if you want to push accepted {p.name} code to GitHub. Found in DevTools → Application → Cookies.
                    </div>
                  </div>
                )}
              </div>
            );
          })}

          {selectedPlatforms.size === 0 && (
            <div style={{ marginTop: 20, padding: 16, textAlign: 'center', color: 'var(--faint)', border: '1px dashed var(--border-2)', borderRadius: 12, fontSize: 14 }}>
              Select a platform above to connect it.
            </div>
          )}

          {/* Terms acceptance — required before connecting a platform */}
          <div style={{ marginTop: 20, fontSize: 13, color: 'var(--muted)' }}>
            <label htmlFor="accept-terms" style={{ display: 'flex', alignItems: 'flex-start', gap: 10, cursor: 'pointer' }}>
              <input
                id="accept-terms"
                type="checkbox"
                required
                checked={acceptedTerms}
                onChange={(e) => setAcceptedTerms(e.target.checked)}
                style={{ marginTop: 3, width: 16, height: 16, accentColor: 'var(--brand)', cursor: 'pointer', flexShrink: 0 }}
              />
              <span>
                I agree to the{' '}
                <a href="/terms" target="_blank" rel="noopener noreferrer" style={{ color: 'var(--brand-d)', fontWeight: 600 }}>Terms of Service</a>
                {' '}and{' '}
                <a href="/privacy" target="_blank" rel="noopener noreferrer" style={{ color: 'var(--brand-d)', fontWeight: 600 }}>Privacy Policy</a>.
              </span>
            </label>
          </div>

          {/* Error / Success messages */}
          {error && <p style={{ color: 'var(--brand-d)', fontSize: 13, marginTop: 16, fontWeight: 600 }}>{error}</p>}
          {success && <p style={{ color: 'var(--brand)', fontSize: 13, marginTop: 16, fontWeight: 600 }}>{success}</p>}

          {/* Connect button */}
          {selectedPlatforms.size > 0 && (
            <button 
              type="button"
              disabled={isSubmitting || !acceptedTerms}
              onClick={handleConnect}
              aria-disabled={isSubmitting || !acceptedTerms}
              title={!acceptedTerms ? 'Accept the Terms of Service and Privacy Policy first' : undefined}
              style={{ 
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                marginTop: 24, 
                width: '100%',
                padding: '14px 20px',
                fontSize: 15,
                fontWeight: 700,
                fontFamily: 'inherit',
                color: '#fff',
                background: 'var(--brand)',
                border: '2px solid var(--brand)',
                borderRadius: 12,
                cursor: isSubmitting || !acceptedTerms ? 'not-allowed' : 'pointer',
                opacity: isSubmitting || !acceptedTerms ? 0.55 : 1,
              }}
            >
              {isSubmitting ? '⏳ Connecting...' : `Connect ${selectedPlatforms.size} platform${selectedPlatforms.size !== 1 ? 's' : ''}`}
            </button>
          )}
          <div style={{ fontSize: 12, color: 'var(--faint)', marginTop: 12, textAlign: 'center' }}>We only pull your public stats. No passwords or tokens needed.</div>
        </div>
      ) : (
        /* All 4 platforms connected */
        <div className="panel" style={{ textAlign: 'center', padding: 32 }}>
          <div style={{ fontSize: 32, marginBottom: 8 }}>🎉</div>
          <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 4 }}>All platforms connected!</div>
          <div style={{ color: 'var(--muted)', fontSize: 14, marginBottom: 20 }}>
            Your stats are being pulled from all 4 platforms.
          </div>
          <button
            type="button"
            onClick={() => router.push('/dashboard')}
            style={{
              padding: '12px 28px',
              fontSize: 14,
              fontWeight: 700,
              fontFamily: 'inherit',
              color: '#fff',
              background: 'var(--brand)',
              border: 'none',
              borderRadius: 10,
              cursor: 'pointer',
            }}
          >
            Go to Dashboard →
          </button>
        </div>
      )}

      {/* Messages shown outside panels */}
      {error && unconnectedPlatforms.length === 0 && <p style={{ color: 'var(--brand-d)', fontSize: 13, marginTop: 16, fontWeight: 600, textAlign: 'center' }}>{error}</p>}
      {success && unconnectedPlatforms.length === 0 && <p style={{ color: 'var(--brand)', fontSize: 13, marginTop: 16, fontWeight: 600, textAlign: 'center' }}>{success}</p>}

      <ConfirmDialog
        open={!!pendingDisconnect}
        title="Disconnect platform"
        message={`Disconnect ${platforms.find(p => p.id === pendingDisconnect)?.name ?? 'this platform'}? You can always reconnect later.`}
        confirmLabel="Disconnect"
        cancelLabel="Keep connected"
        danger
        busy={disconnecting === pendingDisconnect}
        onConfirm={() => pendingDisconnect && handleDisconnect(pendingDisconnect)}
        onCancel={() => setPendingDisconnect(null)}
      />
    </div>
  );
}
