"use client";

import { useEffect, useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import Link from "next/link";
import { GlobalSearch } from "@/components/GlobalSearch";
import { NotificationBell } from "@/components/NotificationBell";
import { MessagesBell } from "@/components/MessagesBell";
import { BadgeShop } from "@/components/BadgeShop";
import { WhosOnline } from "@/components/WhosOnline";
import { ArcadeLauncher } from "@/components/ArcadeLauncher";
import { StudyBuddy } from "@/components/StudyBuddy";
import { OverlayLoader } from "@/components/OverlayLoader";
import { apiFetch } from "@/utils/api";
import { useAuthUserStatus } from "@/lib/useAuthUser";
import { AppNotices } from "@/components/AppNotices";

export default function AppLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const router = useRouter();
  const pathname = usePathname();
  // Shared/deduped /auth/me — every page in this group joins this one request
  // instead of firing its own (see lib/useAuthUser).
  const { user: me, loading: meLoading, reachable } = useAuthUserStatus();
  const [user, setUser] = useState<{ id: string; githubLogin: string; displayName: string | null; avatarUrl?: string } | null>(null);
  const [navOpen, setNavOpen] = useState(false);

  // Close the mobile drawer on navigation.
  useEffect(() => {
    setNavOpen(false);
  }, [pathname]);

  // Reflect drawer state on <body> so the CSS drawer + scrim show/hide.
  useEffect(() => {
    document.body.classList.toggle("nav-open", navOpen);
    return () => document.body.classList.remove("nav-open");
  }, [navOpen]);

  useEffect(() => {
    if (meLoading) return;
    if (me) {
      setUser(me as { id: string; githubLogin: string; displayName: string | null; avatarUrl?: string });
      return;
    }
    if (reachable) router.push(`/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`);
    // Backend unreachable: keep the loader up — redirecting would loop on cold starts.
  }, [me, meLoading, reachable, router]);

  const handleLogout = async () => {
    const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api";
    try {
      await apiFetch(`${API_URL}/auth/logout`, {
        method: "POST",
        credentials: "include",
      });
    } catch {
      // best-effort: even if the request fails, we still clear local state
    }
    router.push("/");
  };

  if (!user) {
    return <OverlayLoader text="Loading Overlay" />;
  }

  return (
    <>
      <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true" focusable="false">
        <symbol id="ic-overview" viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/></symbol>
        <symbol id="ic-analytics" viewBox="0 0 24 24"><line x1="4" y1="20" x2="4" y2="11"/><line x1="10" y1="20" x2="10" y2="4"/><line x1="16" y1="20" x2="16" y2="14"/><line x1="3" y1="20" x2="21" y2="20"/></symbol>
        <symbol id="ic-profile" viewBox="0 0 24 24"><circle cx="12" cy="9" r="3.2"/><path d="M5.5 20c.7-3 3.3-5 6.5-5s5.8 2 6.5 5"/></symbol>
        <symbol id="ic-sync" viewBox="0 0 24 24"><path d="M21 12a9 9 0 1 1-2.6-6.4"/><polyline points="21 3 21 9 15 9"/></symbol>
        <symbol id="ic-settings" viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></symbol>
        <symbol id="ic-bell" viewBox="0 0 24 24"><path d="M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></symbol>
        <symbol id="ic-mail" viewBox="0 0 24 24"><path d="M4 6h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1z"/><polyline points="3.5 7 12 13 20.5 7"/></symbol>
        <symbol id="ic-search" viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.7" y2="16.7"/></symbol>
        <symbol id="ic-logout" viewBox="0 0 24 24"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></symbol>
        <symbol id="ic-flame" viewBox="0 0 24 24"><path d="M12 3c0 3-4 4-4 8a4 4 0 0 0 8 0c0-1.5-1-2.8-1-2.8S16 12 16 14"/><path d="M12 21a6 6 0 0 0 6-6c0-5-6-12-6-12"/></symbol>
        <symbol id="ic-bolt" viewBox="0 0 24 24"><polygon points="13 2 4 14 11 14 10 22 20 9 13 9 13 2"/></symbol>
        <symbol id="ic-github" viewBox="0 0 24 24"><path d="M9 19c-4 1.5-4-2.5-6-3m12 5v-3.5c0-1 .1-1.4-.5-2 2.8-.3 5.5-1.4 5.5-6a4.6 4.6 0 0 0-1.3-3.2 4.3 4.3 0 0 0-.1-3.2s-1-.3-3.4 1.3a11.6 11.6 0 0 0-6 0C6.3 2.8 5.3 3.1 5.3 3.1a4.3 4.3 0 0 0-.1 3.2A4.6 4.6 0 0 0 3.9 9.5c0 4.6 2.7 5.7 5.5 6-.6.6-.6 1.2-.5 2V21"/></symbol>
        <symbol id="ic-menu" viewBox="0 0 24 24"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/></symbol>
        <symbol id="ic-copy" viewBox="0 0 24 24"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></symbol>
        <symbol id="ic-plus" viewBox="0 0 24 24"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></symbol>
        <symbol id="ic-trophy" viewBox="0 0 24 24"><path d="M6 9a6 6 0 0 0 12 0V4H6z"/><path d="M6 5H3v2a3 3 0 0 0 3 3M18 5h3v2a3 3 0 0 1-3 3M9 21h6M12 15v6"/></symbol>
        <symbol id="ic-chatroom" viewBox="0 0 24 24"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></symbol>
        <symbol id="ic-gift" viewBox="0 0 24 24"><polyline points="20 12 20 22 4 22 4 12"/><rect x="2" y="7" width="20" height="5"/><line x1="12" y1="22" x2="12" y2="7"/><path d="M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z"/><path d="M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z"/></symbol>
        <symbol id="ic-bracket" viewBox="0 0 24 24"><polyline points="4 5 9 5 9 12 14 12"/><polyline points="4 19 9 19 9 12"/><line x1="14" y1="12" x2="20" y2="12"/><circle cx="20" cy="12" r="1.4"/></symbol>
      </svg>
      <div className="app">
      {/* SIDEBAR */}
      <div className="side">
        {/* The logo goes to the overlayai.dev landing page (a static page, so a plain link). */}
        <a href="/" className="brand" title="Overlay home">
          { }
          <img src="/overlay-icon.png" alt="Overlay" className="mark" style={{ objectFit: "cover" }} /> Overlay
        </a>
        <div className="nav">
          <Link href="/dashboard" className={pathname === "/dashboard" ? "active" : ""}>
            <svg className="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h5v-6h4v6h5V9.5"/></svg>
            Dashboard
          </Link>
          <Link href="/overview" className={pathname === "/overview" ? "active" : ""}>
            <svg className="ico"><use href="#ic-overview"/></svg>
            Overview
          </Link>
          <Link href="/analytics" className={pathname === "/analytics" ? "active" : ""}>
            <svg className="ico"><use href="#ic-analytics"/></svg>
            Analytics
          </Link>
          <Link href="/interviews" className={pathname === "/interviews" ? "active" : ""}>
            <svg className="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0"/><line x1="12" y1="18" x2="12" y2="21"/></svg>
            Interviews
          </Link>
          <Link href="/codecontest" className={pathname === "/codecontest" ? "active" : ""}>
            <svg className="ico"><use href="#ic-trophy"/></svg>
            CodeContest
          </Link>
          <Link href="/compiler" className={pathname === "/compiler" ? "active" : ""}>
            <svg className="ico" viewBox="0 0 24 24"><polyline points="8 6 3 12 8 18"/><polyline points="16 6 21 12 16 18"/></svg>
            Compiler
          </Link>
          <Link href="/roadmap" className={pathname === "/roadmap" ? "active" : ""}>
            <svg className="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 18l-6-3V4l6 3 6-3 6 3v11l-6 3-6-3z"/><line x1="9" y1="7" x2="9" y2="18"/><line x1="15" y1="4" x2="15" y2="15"/></svg>
            Roadmap
          </Link>
          <Link href="/studyrooms" className={pathname === "/studyrooms" ? "active" : ""}>
            <svg className="ico"><use href="#ic-chatroom"/></svg>
            Study Rooms
          </Link>
          <Link href="/arenas" className={pathname === "/arenas" ? "active" : ""}>
            <svg className="ico"><use href="#ic-bolt"/></svg>
            Flash Arenas
          </Link>
          <Link href="/tournaments" className={pathname === "/tournaments" ? "active" : ""}>
            <svg className="ico"><use href="#ic-bracket"/></svg>
            Tournaments
          </Link>
          <Link href="/public-profile" className={pathname === "/public-profile" ? "active" : ""}>
            <svg className="ico"><use href="#ic-profile"/></svg>
            Public profile
          </Link>
          <Link href="/rewards" className={["/rewards", "/gift", "/leaderboard"].some((p) => pathname?.startsWith(p)) ? "active" : ""}>
            <svg className="ico"><use href="#ic-gift"/></svg>
            Rewards
          </Link>
          <Link href="/notifications" className={pathname === "/notifications" ? "active" : ""}>
            <svg className="ico"><use href="#ic-bell"/></svg>
            Notifications
          </Link>

          <Link href="/settings" className={pathname === "/settings" ? "active" : ""}>
            <svg className="ico"><use href="#ic-settings"/></svg>
            Settings
          </Link>
          <Link href="/help" className={`support-link${pathname === "/help" ? " active" : ""}`} style={{ marginTop: 'auto', opacity: pathname === "/help" ? 1 : 0.7, fontSize: 13, display: 'flex', alignItems: 'center', gap: 12, padding: '10px 16px', color: 'var(--text)', textDecoration: 'none' }}>
            <svg className="ico sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/></svg>
            Help &amp; feedback
          </Link>
        </div>
        <div className="side-foot">
          {user.avatarUrl ? (
            <img src={user.avatarUrl} alt={user.githubLogin} className="av" style={{ border: "none" }} />
          ) : (
            <div className="av">{(user.displayName || user.githubLogin).charAt(0).toUpperCase()}</div>
          )}
          <div className="who">
            <b>{user.displayName || user.githubLogin}</b>
            <span>{(me as { plan?: string } | null)?.plan === "max" ? "Max Plan" : (me as { plan?: string } | null)?.plan === "pro" ? "Pro Plan" : "Free Plan"}</span>
          </div>
          <button className="out" title="Sign out" onClick={handleLogout}>
            <svg className="ico sm" viewBox="0 0 24 24"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>
          </button>
        </div>
      </div>

      {/* MAIN */}
      <div className="main">
        {/* TOPBAR */}
        <div className="topbar">
          <button
            type="button"
            className="menu-btn"
            aria-label={navOpen ? "Close menu" : "Open menu"}
            aria-expanded={navOpen}
            onClick={() => setNavOpen((o) => !o)}
          >
            <svg className="ico" viewBox="0 0 24 24"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/></svg>
          </button>
          
          {(() => {
            let title = "Dashboard";
            if (pathname === "/overview") title = "Overview";
            else if (pathname === "/analytics") title = "Analytics";
            else if (pathname === "/codecontest") title = "CodeContest";
            else if (pathname === "/interviews") title = "Interviews";
            else if (pathname === "/compiler") title = "Compiler";
            else if (pathname === "/roadmap") title = "Roadmap";
            else if (pathname === "/studyrooms") title = "Study Rooms";
            else if (pathname === "/arenas") title = "Flash Arenas";
            else if (pathname === "/tournaments") title = "Tournaments";
            else if (pathname?.startsWith("/u/")) title = "Public profile";
            else if (pathname === "/public-profile") title = "Public profile";
            else if (pathname === "/messages") title = "Messages";
            else if (pathname === "/notifications") title = "Notifications";
            else if (pathname === "/settings") title = "Settings";
            else if (pathname === "/connect") title = "Connect";
            else if (pathname === "/rewards") title = "Rewards";
            else if (pathname === "/gift") title = "Rewards"; // the page's own header says Gift coins
            else if (pathname === "/leaderboard") title = "Rewards";
            else if (pathname === "/help") title = "Help & feedback";

            return (
              <>
                <a href="/" title="Overlay home" style={{ display: "inline-flex", alignItems: "center", flexShrink: 0 }}>
                  { }
                  <img src="/overlay-icon.png" alt="Overlay" width={26} height={26} style={{ borderRadius: 7 }} />
                </a>
                <h1>{title}</h1>
                <span className="hide-mobile"><BadgeShop /></span>
                <span className="hide-mobile"><WhosOnline /></span>
                <ArcadeLauncher />
                <GlobalSearch />
                <button className="ic-btn hide-mobile" title="Refresh" onClick={() => window.location.reload()}>
                  <svg className="ico"><use href="#ic-sync"/></svg>
                </button>
                <MessagesBell />
                <NotificationBell />
              </>
            );
          })()}

        </div>

        {/* CONTENT */}
        <div className="content">
          <AppNotices />
          {children}
        </div>
      </div>
      {navOpen && <div className="scrim" onClick={() => setNavOpen(false)} aria-hidden="true"></div>}
      <StudyBuddy name={user.displayName || user.githubLogin || ""} />
    </div>
    </>
  );
}
