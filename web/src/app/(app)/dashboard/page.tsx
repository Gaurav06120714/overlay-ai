"use client";

import React, { useEffect, useState, useRef, useMemo } from "react";
import { useRouter, usePathname } from "next/navigation";
import Link from "next/link";
import { PlatformChip } from "@/components/PlatformChip";
import { OverlayLoader } from "@/components/OverlayLoader";
import { ProfileBadge } from "@/components/BadgeShop";
import { AiCoachCard } from "@/components/AiCoachCard";
import { ReadinessCard } from "@/components/ReadinessCard";
import { ExportDataButton } from "@/components/ExportDataButton";
import { useAuthUser } from "@/lib/useAuthUser";
import { PLATFORMS, PLATFORM_ORDER, problemUrlFor } from "@/constants/platforms";
// dd/mm/yyyy
function formatDate(tsSeconds: number): string {
  return new Date(tsSeconds * 1000).toLocaleDateString("en-GB");
}

export default function DashboardPage() {
  const router = useRouter();
  const view = usePathname() === "/overview" ? "overview" : "dashboard";
  const [user, setUser] = useState<{ id: string; githubLogin: string; displayName: string | null } | null>(null);
  const [stats, setStats] = useState<any>(null);
  const [statsError, setStatsError] = useState(false);
  const [platformHeatmaps, setPlatformHeatmaps] = useState<Record<string, { cls: string; count: number; dateStr: string }[]>>({});
  const [activeHeatTab, setActiveHeatTab] = useState<string>("");
  const [recentSubs, setRecentSubs] = useState<any[]>([]);
  const [connUsers, setConnUsers] = useState<Record<string, string>>({}); // platform → connected username
  const [handle, setHandle] = useState<string | null>(null); // public profile handle (works for email/Google logins too)
  // Shared/deduped /auth/me (was: two independent fetches below → 3 calls per visit).
  const { user: authedUser, loading: authLoading } = useAuthUser();

  useEffect(() => {
    // Real profile handle (githubLogin is null for email/Google sign-ins).
    if (authedUser?.handle) setHandle(authedUser.handle);
  }, [authedUser]);

  // Connected platform usernames, for the @handle chips in the profile header.
  useEffect(() => {
    const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api";
    fetch(`${API_URL}/platforms`, { credentials: "include" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d) return;
        const list = Array.isArray(d) ? d : (d.platforms || d.connections || []);
        const map: Record<string, string> = {};
        for (const c of list) if (c?.platform && c?.username) map[c.platform] = c.username;
        setConnUsers(map);
      })
      .catch(() => {});
  }, []);
  const [hoveredCell, setHoveredCell] = useState<{ x: number, y: number, text: string } | null>(null);

  const [isLoading, setIsLoading] = useState(true);
  const [copied, setCopied] = useState(false);
  const [showAllSubs, setShowAllSubs] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [isTagDropdownOpen, setIsTagDropdownOpen] = useState(false);
  const [tagSearchQuery, setTagSearchQuery] = useState("");
  
  const [selectedPlatforms, setSelectedPlatforms] = useState<string[]>([]);
  
  const tagDropdownRef = useRef<HTMLDivElement>(null);
  const [isPlatformDropdownOpen, setIsPlatformDropdownOpen] = useState(false);
  const platformDropdownRef = useRef<HTMLDivElement>(null);
  
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (tagDropdownRef.current && !tagDropdownRef.current.contains(e.target as Node)) {
        setIsTagDropdownOpen(false);
      }
      if (platformDropdownRef.current && !platformDropdownRef.current.contains(e.target as Node)) {
        setIsPlatformDropdownOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Extract all tags from recentSubs
  const availableTags = useMemo(() => {
    const counts: Record<string, number> = {};
    recentSubs.forEach(sub => {
      let subTags: string[] = [];
      if (sub.topicTags) {
        subTags = sub.topicTags.map((t: any) => t.name.toUpperCase());
      } else if (sub.tags) {
        subTags = sub.tags.map((t: string) => t.toUpperCase());
      }
      // deduplicate tags for a single submission
      const uniqueSubTags = Array.from(new Set(subTags));
      uniqueSubTags.forEach(t => {
        counts[t] = (counts[t] || 0) + 1;
      });
    });
    return Object.entries(counts)
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  }, [recentSubs]);

  const VISIBLE_COUNT = 15;
  const filteredSubs = recentSubs.filter((sub) => {
    // 1. Text search
    const q = searchQuery.trim().toLowerCase();
    const matchesSearch = !q || (sub.title || "").toLowerCase().includes(q) || (sub.titleSlug || "").toLowerCase().includes(q);
    
    // 2. Tag filter
    let matchesTags = true;
    if (selectedTags.length > 0) {
      let subTags: string[] = [];
      if (sub.topicTags) subTags = sub.topicTags.map((t: any) => t.name.toUpperCase());
      else if (sub.tags) subTags = sub.tags.map((t: string) => t.toUpperCase());
      
      matchesTags = selectedTags.some(tag => subTags.includes(tag));
    }

    // 3. Platform filter
    let matchesPlatform = true;
    if (selectedPlatforms.length > 0) {
      matchesPlatform = selectedPlatforms.includes((sub.platform || "").toLowerCase());
    }

    return matchesSearch && matchesTags && matchesPlatform;
  });

  const visibleSubs = showAllSubs || searchQuery.trim() || selectedTags.length > 0 || selectedPlatforms.length > 0 ? filteredSubs : filteredSubs.slice(0, VISIBLE_COUNT);
  const hasMore = !searchQuery.trim() && selectedTags.length === 0 && selectedPlatforms.length === 0 && filteredSubs.length > VISIBLE_COUNT;

  const fetchStats = async (force = false) => {
    try {
      const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api';
      const url = force ? `${API_URL}/stats?force=true` : `${API_URL}/stats`;
      const res = await fetch(url, {
        credentials: 'include'
      });
      
      if (res.ok) {
        const data = await res.json();
        setStats(data);
        
        // Build per-platform + merged heatmaps
        const mergedHeatmap: Record<string, number> = {};
        const perPlatformHeatmapData: Record<string, Record<string, number>> = {};
        let allRecent: any[] = [];
        
        Object.keys(data?.platforms || {}).forEach((pKey) => {
          const p = data.platforms[pKey];
          
          // Heatmap — build both merged and per-platform
          if (p.heatmap) {
            const pHeatmap = typeof p.heatmap === 'string' ? JSON.parse(p.heatmap) : p.heatmap;
            if (!perPlatformHeatmapData[pKey]) perPlatformHeatmapData[pKey] = {};
            Object.entries(pHeatmap).forEach(([ts, count]) => {
              const dateStr = new Date(parseInt(ts) * 1000).toISOString().split('T')[0];
              mergedHeatmap[dateStr] = (mergedHeatmap[dateStr] || 0) + (count as number);
              perPlatformHeatmapData[pKey][dateStr] = (perPlatformHeatmapData[pKey][dateStr] || 0) + (count as number);
            });
          }
          
          // Recent
          if (p.recent) {
            const recents = p.recent.map((r: any) => ({
              ...r,
              platform: pKey
            }));
            allRecent = allRecent.concat(recents);
          }
        });

        // Helper: generate 365 cells from a date→count map
        const buildCells = (hmap: Record<string, number>): { cls: string; count: number; dateStr: string }[] => {
          const cells: { cls: string; count: number; dateStr: string }[] = [];
          const today = new Date();
          for (let i = 364; i >= 0; i--) {
            const d = new Date(today);
            d.setDate(today.getDate() - i);
            const year = d.getFullYear();
            const month = String(d.getMonth() + 1).padStart(2, '0');
            const day = String(d.getDate()).padStart(2, '0');
            const dStrLocal = `${year}-${month}-${day}`;
            const dStrUtc = d.toISOString().split('T')[0];
            const count = hmap[dStrUtc] || hmap[dStrLocal] || 0;
            
            let cls = "";
            if (count >= 5) cls = "l4";
            else if (count >= 3) cls = "l3";
            else if (count >= 2) cls = "l2";
            else if (count >= 1) cls = "l1";
            
            const dateStr = d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
            cells.push({ cls, count, dateStr });
          }
          return cells;
        };

        // Build per-platform heatmap cells
        const perPlatCells: Record<string, { cls: string; count: number; dateStr: string }[]> = {};
        Object.keys(perPlatformHeatmapData).forEach((pKey) => {
          perPlatCells[pKey] = buildCells(perPlatformHeatmapData[pKey]);
        });
        setPlatformHeatmaps(perPlatCells);
        
        // Default to first available platform
        const firstAvailable = PLATFORM_ORDER.find(pid => perPlatCells[pid]);
        if (firstAvailable) {
          setActiveHeatTab(firstAvailable);
        }
        
        // Sort recent
        allRecent.sort((a, b) => b.timestamp - a.timestamp);
        setRecentSubs(allRecent);
        
      } else if (res.status === 404) {
        router.push("/connect");
      }
    } catch (err) {
      setStatsError(true);
      console.warn("Stats API unreachable — is web-backend (:4000) running?", err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    // Gate on the shared /auth/me result (deduped via useAuthUser).
    // Wait for resolution before deciding — null means "signed out", not "loading".
    if (authLoading) return;
    if (!authedUser) {
      router.push("/login");
      return;
    }
    setUser(authedUser as { id: string; githubLogin: string; displayName: string | null });
    fetchStats();
  }, [authLoading, authedUser, router]);

  const handleCopyLink = () => {
    if (user) {
      navigator.clipboard.writeText(`${window.location.origin}/u/${handle || user.githubLogin || user.id}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  if (isLoading || !user) {
    return <OverlayLoader text="Loading your dashboard" />;
  }

  return (
    <>
      {statsError && (
        <div role="alert" style={{ margin: "0 0 16px", padding: "10px 14px", borderRadius: 10, background: "#fef3c7", color: "#92400e", fontSize: 14, border: "1px solid #fde68a" }}>
          ⚠️ Couldn&apos;t reach the backend — showing cached/partial data. Make sure web-backend (:4000) is running, then refresh.
        </div>
      )}
      {/* Dashboard = profile, key stats and AI Coach; Overview (/overview) = charts, platforms, submissions. */}
      {view === "dashboard" && (<>
      {/* PROFILE HEADER */}
      <section className="phead phead-dash">
        <div className="pav">{(user.displayName || user.githubLogin || handle || "U").charAt(0).toUpperCase()}</div>
        <div className="pid">
          <div className="nm" style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
            <span style={{ wordBreak: "break-word", overflowWrap: "anywhere" }}>
              {user.displayName || user.githubLogin || handle}
            </span>
            <ProfileBadge size={22} style={{ flexShrink: 0 }} />
          </div>
          <div className="ln" style={{ wordBreak: "break-all", overflowWrap: "anywhere" }}>
            {typeof window !== "undefined" ? window.location.host : "overlayai.dev"}/u/{handle || user.githubLogin || ""}
          </div>
          <div className="chips">
            {Object.keys(stats?.platforms || {}).map(platformId => {
              if (!stats.platforms[platformId]) return null;
              const username = connUsers[platformId];
              const profileLink = username && PLATFORMS[platformId] ? PLATFORMS[platformId].profileUrl(username) : "#";
              return (
                <a 
                  href={profileLink} 
                  target={profileLink !== "#" ? "_blank" : undefined} 
                  rel={profileLink !== "#" ? "noopener noreferrer" : undefined}
                  className="pchip" 
                  key={platformId}
                  style={{ textDecoration: 'none', cursor: profileLink !== "#" ? 'pointer' : 'default' }}
                >
                  <PlatformChip platformId={platformId} size="sm" showName variant="ghost" />
                  {username && <span style={{ color: "var(--faint)", fontFamily: "monospace", fontSize: 11, marginLeft: 4 }}>@{username}</span>}
                </a>
              );
            })}
          </div>
        </div>
        <div className="pa">
          <button className="btn" type="button" onClick={handleCopyLink}>
            <svg className="ico sm" aria-hidden="true"><use href="#ic-copy"/></svg>
            {copied ? "Copied ✓" : "Copy profile link"}
          </button>
          <ExportDataButton />
          <Link href="/connect" className="btn brand">
            <svg className="ico sm" aria-hidden="true"><use href="#ic-plus"/></svg> Connect platform
          </Link>
        </div>
      </section>



      {/* STAT ROW */}
      <section className="stats" aria-label="Key stats">
        <div className="stat">
          <div className="l"><svg className="ico sm" aria-hidden="true"><use href="#ic-analytics"/></svg> Total solved</div>
          <div className="n">{stats?.totalSolved?.toLocaleString() || "0"}</div>
          <div className="d">across all platforms</div>
        </div>
        <div className="stat">
          <div className="l"><svg className="ico sm" aria-hidden="true"><use href="#ic-bolt"/></svg> Contests</div>
          <div className="n">{stats?.totalContests?.toLocaleString() || "0"}</div>
          <div className="d">contests participated</div>
        </div>
        {(() => {
          const ps = Object.values(stats?.platforms || {}).filter(
            (p: any) => typeof p?.accuracy === "number" && p.accuracy > 0
          );
          if (!ps.length) return null;
          const avg = Math.round(ps.reduce((s: number, p: any) => s + p.accuracy, 0) / ps.length);
          return (
            <div className="stat">
              <div className="l"><svg className="ico sm" aria-hidden="true"><use href="#ic-analytics"/></svg> Accuracy</div>
              <div className="n">{avg}%</div>
              <div className="d">avg acceptance rate</div>
            </div>
          );
        })()}
        {stats?.platforms?.leetcode && (
          <div className="stat">
            <div className="l"><PlatformChip platformId="leetcode" size="sm" showName={false} variant="ghost" /> LeetCode</div>
            <div className="n">{stats.platforms.leetcode.total?.toLocaleString() || "0"}</div>
            <div className="d">problems solved</div>
          </div>
        )}
        {stats?.platforms?.codeforces && (
          <div className="stat">
            <div className="l"><PlatformChip platformId="codeforces" size="sm" showName={false} variant="ghost" /> Codeforces</div>
            <div className="n">{stats.platforms.codeforces.total?.toLocaleString() || "0"}</div>
            <div className="d">problems solved</div>
          </div>
        )}
        {stats?.platforms?.codechef && (
          <div className="stat">
            <div className="l"><PlatformChip platformId="codechef" size="sm" showName={false} variant="ghost" /> CodeChef</div>
            <div className="n">{stats.platforms.codechef.total?.toLocaleString() || "0"}</div>
            <div className="d">problems solved</div>
          </div>
        )}
        {stats?.platforms?.codechef?.rating && (
          <div className="stat">
            <div className="l"><PlatformChip platformId="codechef" size="sm" showName={false} variant="ghost" /> CodeChef Rating</div>
            <div className="n">{stats.platforms.codechef.rating.toLocaleString()}</div>
            <div className="d">
              <span style={{ color: "var(--brand)" }}>{"★".repeat(stats.platforms.codechef.stars || 0)}</span>
              {stats.platforms.codechef.highestRating ? ` · peak ${stats.platforms.codechef.highestRating}` : ""}
              {stats.platforms.codechef.globalRank ? ` · #${stats.platforms.codechef.globalRank.toLocaleString()} global` : ""}
            </div>
          </div>
        )}
        {stats?.platforms?.hackerrank && (
          <div className="stat">
            <div className="l"><PlatformChip platformId="hackerrank" size="sm" showName={false} variant="ghost" /> HackerRank</div>
            <div className="n">{stats.platforms.hackerrank.total?.toLocaleString() || "0"}</div>
            <div className="d">problems solved</div>
          </div>
        )}
      </section>

      <ReadinessCard solved={stats?.totalSolved || 0} />

      {/* AI Coach — personalised "what to solve next" */}
      <AiCoachCard />

      <Link href="/overview" className="panel dash-more">
        <span><b>Overview</b> — difficulty, submission activity, platforms and recent accepted submissions</span>
        <span aria-hidden="true">→</span>
      </Link>
      </>)}

      {view === "overview" && (<>
      {/* ROW: ring + heatmap + platforms */}
      <div className="grid g-3">
        {/* LeetCode-style difficulty ring (only if LeetCode connected) */}
        {stats?.platforms?.leetcode ? (
          <section className="panel">
            <h2 className="h">Difficulty <span className="tag">LeetCode</span></h2>
            <div className="ringwrap">
              <div className="ring" role="img" aria-label="Difficulty breakdown">
                <div className="rc"><b>{stats.platforms.leetcode.total?.toLocaleString() || "0"}</b><span>solved</span></div>
              </div>
              <div className="rleg">
                <div className="r"><span className="sw e"></span> Easy <span className="v">{stats.platforms.leetcode.easy || 0}</span></div>
                <div className="r"><span className="sw m"></span> Medium <span className="v">{stats.platforms.leetcode.medium || 0}</span></div>
                <div className="r"><span className="sw h"></span> Hard <span className="v">{stats.platforms.leetcode.hard || 0}</span></div>
              </div>
            </div>
          </section>
        ) : (
          <section className="panel" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--muted)', minHeight: 200, flexDirection: 'column' }}>
            <svg className="ico mb-2" aria-hidden="true" style={{ width: 32, height: 32, opacity: 0.5 }}><use href="#ic-plus"/></svg>
            <p style={{ fontSize: 14 }}>Connect LeetCode for difficulty breakdown</p>
          </section>
        )}

        {/* GitHub-style heatmap with per-platform tabs */}
        <section className="panel">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <h2 className="h">Submission activity <span className="tag">last 12 months</span></h2>
            <button
              type="button"
              onClick={() => { setIsLoading(true); fetchStats(true); }}
              title="Force refresh from platforms"
              style={{
                background: 'none',
                border: '1px solid var(--border, #e0dcd6)',
                borderRadius: '8px',
                padding: '5px 10px',
                cursor: 'pointer',
                color: 'var(--muted)',
                fontSize: '12px',
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
                transition: 'color .2s, border-color .2s',
              }}
              onMouseEnter={e => { e.currentTarget.style.color = 'var(--accent, #1D2F9C)'; e.currentTarget.style.borderColor = 'var(--accent, #1D2F9C)'; }}
              onMouseLeave={e => { e.currentTarget.style.color = 'var(--muted)'; e.currentTarget.style.borderColor = 'var(--border, #e0dcd6)'; }}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/></svg>
              Refresh
            </button>
          </div>

          {/* Platform tabs */}
          {Object.keys(platformHeatmaps).length > 0 && (
            <div className="heat-tabs">
              {PLATFORM_ORDER.filter(pid => platformHeatmaps[pid]).map(pid => {
                const config = PLATFORMS[pid];
                if (!config) return null;
                return (
                  <button
                    key={pid}
                    type="button"
                    className={`heat-tab ${activeHeatTab === pid ? "active" : ""}`}
                    onClick={() => setActiveHeatTab(pid)}
                  >
                    <span className="tab-dot" style={{ background: config.color }} />
                    {config.name}
                  </button>
                );
              })}
            </div>
          )}

          {activeHeatTab && platformHeatmaps[activeHeatTab] && (() => {
            const activeCells = platformHeatmaps[activeHeatTab];
            const heatClass = `heat heat-${PLATFORMS[activeHeatTab]?.iconClass || ""}`;

            // Color scales for the legend per platform
            const legendColors: Record<string, string[]> = {
              leetcode:   ["#efe7df", "#ffe4b5", "#ffc14d", "#ffa116", "#d48400"],
              codeforces: ["#efe7df", "#b8ddf5", "#6cb8e6", "#1f8acb", "#14608e"],
              codechef:   ["#efe7df", "#d9c4ac", "#b89070", "#7a5230", "#5a3a1e"],
              hackerrank: ["#efe7df", "#f5b0a3", "#e87a6a", "var(--brand)", "#a0321f"],
            };
            const colors = legendColors[activeHeatTab] || ["#efe7df", "#fbd6c6", "#f5a888", "#f0764f", "#1D2F9C"];

            return (
              <>
                <div className={heatClass} role="img" aria-label={`Submission heatmap – ${PLATFORMS[activeHeatTab]?.name}`} aria-hidden="true">
                  {activeCells.map((c, i) => (
                    <i 
                      key={i} 
                      className={c.cls || undefined} 
                      onMouseEnter={(e) => {
                        const rect = e.currentTarget.getBoundingClientRect();
                        setHoveredCell({
                          x: rect.left + rect.width / 2,
                          y: rect.top,
                          text: `${c.count} submission${c.count === 1 ? '' : 's'} on ${c.dateStr}`
                        });
                      }}
                      onMouseLeave={() => setHoveredCell(null)}
                    ></i>
                  ))}
                </div>
                {hoveredCell && (
                  <div style={{
                    position: 'fixed',
                    top: hoveredCell.y - 8,
                    left: hoveredCell.x,
                    transform: 'translate(-50%, -100%)',
                    background: 'var(--tooltip-bg, #222)',
                    color: '#fff',
                    padding: '6px 10px',
                    borderRadius: '6px',
                    fontSize: '12px',
                    fontWeight: 500,
                    pointerEvents: 'none',
                    zIndex: 9999,
                    whiteSpace: 'nowrap',
                    boxShadow: '0 4px 12px rgba(0,0,0,0.15)'
                  }}>
                    {hoveredCell.text}
                    <div style={{
                      position: 'absolute',
                      bottom: '-4px',
                      left: '50%',
                      transform: 'translateX(-50%)',
                      borderWidth: '4px 4px 0',
                      borderStyle: 'solid',
                      borderColor: 'var(--tooltip-bg, #222) transparent transparent transparent'
                    }} />
                  </div>
                )}
                <div className="heat-legend">
                  Less {colors.map((c, i) => (
                    <i key={i} style={{ background: c }}></i>
                  ))} More
                </div>
              </>
            );
          })()}
        </section>

        {/* platform breakdown */}
        <section className="panel">
          <h2 className="h">By platform</h2>
          <div className="pf">
            {Object.keys(stats?.platforms || {}).map(platformId => {
              const pData = stats.platforms[platformId];
              if (!pData || !pData.total) return null;
              
              const config = PLATFORMS[platformId];
              if (!config) return null;
              
              const width = Math.min(100, Math.max(1, (pData.total / (stats.totalSolved || 1)) * 100));

              return (
                <div className="pf-row" key={platformId}>
                  <span className="lab"><PlatformChip platformId={platformId} size="sm" showName={false} variant="ghost" />{config.name}</span>
                  <span className="pf-bar"><i style={{ width: `${width}%`, background: config.color }}></i></span>
                  <span className="val">{pData.total.toLocaleString()}</span>
                </div>
              );
            })}
            
            {(!stats?.platforms || Object.keys(stats.platforms).length === 0) && (
              <div style={{ padding: 20, textAlign: 'center', color: 'var(--muted)', fontSize: 14 }}>
                No platforms connected yet.
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Codeforces-style recent submissions table */}
      <section className="panel">
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "16px", flexWrap: "wrap", marginBottom: "4px" }}>
          <h2 className="h" style={{ margin: 0 }}>Recent accepted submissions <span className="tag">across all platforms</span></h2>
          <div style={{ display: "flex", alignItems: "center", gap: "8px", flex: "1", minWidth: "220px", maxWidth: "600px", justifyContent: "flex-end" }}>
            
            {/* Platform Dropdown */}
            <div ref={platformDropdownRef} style={{ position: "relative" }}>
              <button
                type="button"
                onClick={() => setIsPlatformDropdownOpen(!isPlatformDropdownOpen)}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "8px",
                  padding: "9px 12px",
                  border: "1px solid var(--border, #e0dcd6)",
                  borderRadius: "10px",
                  fontSize: "13.5px",
                  fontFamily: "inherit",
                  background: "var(--subtle, #f9f7f4)",
                  color: "var(--ink, #1a1a1a)",
                  cursor: "pointer",
                  whiteSpace: "nowrap",
                  outline: "none",
                  transition: "border-color .2s",
                }}
                onFocus={(e) => { e.currentTarget.style.borderColor = "var(--accent, #1D2F9C)"; }}
                onBlur={(e) => { e.currentTarget.style.borderColor = "var(--border, #e0dcd6)"; }}
              >
                Platforms {selectedPlatforms.length > 0 && <span style={{ background: "var(--accent)", color: "#fff", padding: "2px 6px", borderRadius: "10px", fontSize: "11px" }}>{selectedPlatforms.length}</span>}
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ transform: isPlatformDropdownOpen ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s' }}><polyline points="6 9 12 15 18 9" /></svg>
              </button>

              {isPlatformDropdownOpen && (
                <div style={{
                  position: "absolute",
                  top: "calc(100% + 4px)",
                  right: 0,
                  width: "180px",
                  background: "#fff",
                  border: "1px solid var(--border)",
                  borderRadius: "10px",
                  boxShadow: "0 4px 12px rgba(0,0,0,0.1)",
                  zIndex: 100,
                  display: "flex",
                  flexDirection: "column",
                  overflow: "hidden"
                }}>
                  <div style={{ padding: "6px", maxHeight: "250px", overflowY: "auto", display: "flex", flexDirection: "column", gap: "2px" }}>
                  {[
                    ...(stats?.platforms?.leetcode ? [{ value: "leetcode", label: "LeetCode" }] : []),
                    ...(stats?.platforms?.codeforces ? [{ value: "codeforces", label: "Codeforces" }] : []),
                    ...(stats?.platforms?.codechef ? [{ value: "codechef", label: "CodeChef" }] : []),
                    ...(stats?.platforms?.hackerrank ? [{ value: "hackerrank", label: "HackerRank" }] : [])
                  ].map(option => (
                    <label
                      key={option.value}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "8px",
                        padding: "6px 8px",
                        cursor: "pointer",
                        borderRadius: "6px",
                        fontSize: "13.5px",
                        transition: "background .2s"
                      }}
                      onMouseEnter={e => e.currentTarget.style.background = "var(--subtle, #f9f7f4)"}
                      onMouseLeave={e => e.currentTarget.style.background = "transparent"}
                    >
                      <input
                        type="checkbox"
                        checked={selectedPlatforms.includes(option.value)}
                        onChange={(e) => {
                          if (e.target.checked) setSelectedPlatforms([...selectedPlatforms, option.value]);
                          else setSelectedPlatforms(selectedPlatforms.filter(p => p !== option.value));
                          setShowAllSubs(false);
                        }}
                        style={{ margin: 0, cursor: "pointer", accentColor: "var(--accent)" }}
                      />
                      {option.label}
                    </label>
                  ))}
                  </div>
                  {selectedPlatforms.length > 0 && (
                    <div style={{ padding: "6px 8px", borderTop: "1px solid var(--border)", background: "var(--subtle, #f9f7f4)" }}>
                      <button
                        type="button"
                        onClick={() => { setSelectedPlatforms([]); setShowAllSubs(false); }}
                        style={{ width: "100%", background: "transparent", border: "none", color: "var(--accent)", fontSize: "12px", cursor: "pointer", padding: "4px" }}
                      >
                        Clear filters
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
            
            {/* Tag Dropdown */}
            {availableTags.length > 0 && (
              <div ref={tagDropdownRef} style={{ position: "relative" }}>
                <button
                  type="button"
                  onClick={() => setIsTagDropdownOpen(!isTagDropdownOpen)}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "8px",
                    padding: "9px 12px",
                    border: "1px solid var(--border, #e0dcd6)",
                    borderRadius: "10px",
                    fontSize: "13.5px",
                    fontFamily: "inherit",
                    background: "var(--subtle, #f9f7f4)",
                    color: "var(--ink, #1a1a1a)",
                    cursor: "pointer",
                    whiteSpace: "nowrap",
                    outline: "none",
                    transition: "border-color .2s",
                  }}
                  onFocus={(e) => { e.currentTarget.style.borderColor = "var(--accent, #1D2F9C)"; }}
                  onBlur={(e) => { e.currentTarget.style.borderColor = "var(--border, #e0dcd6)"; }}
                >
                  Recent Tags {selectedTags.length > 0 && <span style={{ background: "var(--accent)", color: "#fff", padding: "2px 6px", borderRadius: "10px", fontSize: "11px" }}>{selectedTags.length}</span>}
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ transform: isTagDropdownOpen ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s' }}><polyline points="6 9 12 15 18 9" /></svg>
                </button>
                
                {isTagDropdownOpen && (
                  <div style={{
                    position: "absolute",
                    top: "calc(100% + 4px)",
                    right: 0,
                    width: "260px",
                    background: "#fff",
                    border: "1px solid var(--border)",
                    borderRadius: "10px",
                    boxShadow: "0 4px 12px rgba(0,0,0,0.1)",
                    zIndex: 100,
                    display: "flex",
                    flexDirection: "column",
                    maxHeight: "300px"
                  }}>
                    <div style={{ padding: "8px", borderBottom: "1px solid var(--border)" }}>
                      <input
                        type="text"
                        placeholder="Search recent tags..."
                        value={tagSearchQuery}
                        onChange={e => setTagSearchQuery(e.target.value)}
                        style={{
                          width: "100%",
                          padding: "6px 8px",
                          border: "none",
                          outline: "none",
                          fontSize: "13px",
                          fontFamily: "inherit",
                          background: "var(--subtle, #f9f7f4)",
                          borderRadius: "6px",
                          color: "var(--ink)"
                        }}
                      />
                    </div>
                    <div style={{ overflowY: "auto", flex: 1, padding: "4px", display: "flex", flexDirection: "column" }}>
                      {availableTags
                        .filter(t => t.name.includes(tagSearchQuery.toUpperCase()))
                        .map(tag => (
                          <label key={tag.name} style={{
                            display: "flex",
                            alignItems: "center",
                            gap: "8px",
                            padding: "8px",
                            cursor: "pointer",
                            fontSize: "13px",
                            color: "var(--ink)",
                            borderRadius: "6px"
                          }}
                          onMouseOver={e => e.currentTarget.style.background = "var(--subtle, #f9f7f4)"}
                          onMouseOut={e => e.currentTarget.style.background = "transparent"}
                          >
                            <input
                              type="checkbox"
                              checked={selectedTags.includes(tag.name)}
                              onChange={(e) => {
                                if (e.target.checked) setSelectedTags([...selectedTags, tag.name]);
                                else setSelectedTags(selectedTags.filter(t => t !== tag.name));
                                setShowAllSubs(false);
                              }}
                              style={{ accentColor: "var(--accent)" }}
                            />
                            <span style={{ flex: 1 }}>{tag.name}</span>
                            <span style={{ color: "var(--muted)", fontSize: "12px" }}>({tag.count})</span>
                          </label>
                        ))}
                      {availableTags.filter(t => t.name.includes(tagSearchQuery.toUpperCase())).length === 0 && 
                        <div style={{ padding: "12px", textAlign: "center", color: "var(--muted)", fontSize: "13px" }}>No tags match</div>}
                    </div>
                    <div style={{ padding: "6px 8px", fontSize: "11px", color: "var(--muted)", borderTop: "1px solid var(--border)", textAlign: "center", background: "var(--subtle, #f9f7f4)", borderBottomLeftRadius: "10px", borderBottomRightRadius: "10px" }}>
                      Tags compiled from your recent submissions
                    </div>
                  </div>
                )}
              </div>
            )}

            <div style={{ position: "relative", flex: "1" }}>
              <svg
                width="15" height="15" viewBox="0 0 24 24" fill="none"
                stroke="var(--ink-2, #888)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
                style={{ position: "absolute", left: "12px", top: "50%", transform: "translateY(-50%)", pointerEvents: "none" }}
              >
                <circle cx="11" cy="11" r="8" />
                <line x1="21" y1="21" x2="16.65" y2="16.65" />
              </svg>
              <input
                type="text"
                placeholder="Search problems…"
                value={searchQuery}
                onChange={(e) => { setSearchQuery(e.target.value); setShowAllSubs(false); }}
                style={{
                  width: "100%",
                  padding: "9px 12px 9px 36px",
                  border: "1px solid var(--border, #e0dcd6)",
                  borderRadius: "10px",
                  fontSize: "13.5px",
                  fontFamily: "inherit",
                  background: "var(--subtle, #f9f7f4)",
                  color: "var(--ink, #1a1a1a)",
                  outline: "none",
                  transition: "border-color .2s, box-shadow .2s",
                }}
                onFocus={(e) => {
                  e.currentTarget.style.borderColor = "var(--accent, #1D2F9C)";
                  e.currentTarget.style.boxShadow = "0 0 0 3px rgba(216,67,31,0.1)";
                }}
                onBlur={(e) => {
                  e.currentTarget.style.borderColor = "var(--border, #e0dcd6)";
                  e.currentTarget.style.boxShadow = "none";
                }}
              />
            </div>
          </div>
        </div>
        {filteredSubs.length === 0 ? (
          <div style={{ padding: 40, textAlign: 'center', color: 'var(--muted)' }}>
            {(searchQuery.trim() || selectedTags.length > 0) ? `No problems found.` : "No recent submissions found."}
          </div>
        ) : (
          <>
            <div className="tbl-wrap">
            <table>
              <thead>
                <tr>
                  <th scope="col">Problem</th>
                  <th scope="col">Source</th>
                  <th scope="col">Rating/Diff</th>
                  <th scope="col">Verdict</th>
                  <th scope="col" className="tright">When</th>
                </tr>
              </thead>
              <tbody>
                {visibleSubs.map((sub, i) => {
                  const url = problemUrlFor(sub.platform, sub.titleSlug);
                  const date = new Date(sub.timestamp * 1000);
                  return (
                    <tr key={i}>
                      <td className="prob-name">
                        {url ? (
                          <a href={url} target="_blank" rel="noopener noreferrer" title="Open problem ↗" style={{ color: "inherit", textDecoration: "none" }}
                             onMouseOver={(e) => (e.currentTarget.style.color = "var(--brand)")}
                             onMouseOut={(e) => (e.currentTarget.style.color = "inherit")}>
                            {sub.title}
                          </a>
                        ) : (
                          sub.title
                        )}
                      </td>
                      <td>
                        <span className="src">
                          <PlatformChip platformId={sub.platform} size="sm" showName={false} variant="ghost" />
                          <span style={{ textTransform: 'capitalize' }}>{sub.platform}</span>
                        </span>
                      </td>
                      <td>
                        {sub.rating ? (
                          <span className="pill-d rate">{sub.rating}</span>
                        ) : (
                          <span className="pill-d med" style={{ opacity: 0.5 }}>-</span>
                        )}
                      </td>
                      <td className="verd">Accepted</td>
                      <td className="tright">{`${String(date.getDate()).padStart(2,'0')}-${String(date.getMonth()+1).padStart(2,'0')}-${date.getFullYear()}`}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            </div>
            {hasMore && (
              <button
                type="button"
                onClick={() => setShowAllSubs((prev) => !prev)}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "6px",
                  width: "100%",
                  padding: "12px 0",
                  marginTop: "4px",
                  background: "transparent",
                  border: "1px solid var(--border)",
                  borderRadius: "10px",
                  cursor: "pointer",
                  fontFamily: "inherit",
                  fontWeight: 600,
                  fontSize: "13.5px",
                  color: "var(--ink-2)",
                  transition: "all .2s ease",
                }}
                onMouseOver={(e) => {
                  e.currentTarget.style.background = "var(--subtle, #f5f3ef)";
                  e.currentTarget.style.color = "var(--ink)";
                }}
                onMouseOut={(e) => {
                  e.currentTarget.style.background = "transparent";
                  e.currentTarget.style.color = "var(--ink-2)";
                }}
              >
                {showAllSubs
                  ? `Show less`
                  : `Show all ${recentSubs.length} problems`}
                <svg
                  width="14" height="14" viewBox="0 0 24 24" fill="none"
                  stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
                  style={{
                    transition: "transform .2s ease",
                    transform: showAllSubs ? "rotate(180deg)" : "rotate(0deg)",
                  }}
                >
                  <polyline points="6 9 12 15 18 9" />
                </svg>
              </button>
            )}
          </>
        )}
      </section>
      </>)}
    </>
  );
}
