"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { PlatformChip } from "@/components/PlatformChip";
import { OverlayLoader } from "@/components/OverlayLoader";
import { useAuthUser } from "@/lib/useAuthUser";

export default function PublicProfileSettings() {
  // Shared/deduped /auth/me (lib/useAuthUser) — was an independent fetch here.
  const { user } = useAuthUser();
  const [copied, setCopied] = useState(false);
  // Live origin (falls back to http://localhost:3000 before hydration) so the
  // shared link actually works.
  const [origin, setOrigin] = useState("");

  useEffect(() => {
    if (typeof window !== "undefined") setOrigin(window.location.origin);
  }, []);

  const handleCopy = () => {
    if (!user) return;
    const handle = user.handle || user.githubLogin;
    navigator.clipboard.writeText(`${origin}/u/${handle}`);
    setCopied(true);
    setTimeout(() => setCopied(false), 1300);
  };

  if (!user) {
    return <OverlayLoader text="Loading profile" />;
  }

  const username = user.handle || user.githubLogin || user.email || "user";
  const initial = username.charAt(0).toUpperCase();

  return (
    <>
      <section className="panel full">
        <h2 className="h">
          Your public link <span className="live"><span className="pulse"></span> Live</span>
        </h2>
        <div className="urlrow">
          <span className="url">{(origin.replace(/^https?:\/\//, "") || "localhost:3000")}/u/{username}</span>
          <button className="btn" type="button" onClick={handleCopy}>
            <svg className="ico sm" aria-hidden="true"><use href="#ic-copy"/></svg> {copied ? "Copied ✓" : "Copy"}
          </button>
          <a className="btn" href={`/u/${username}`} target="_blank" rel="noopener noreferrer">Open ↗</a>
          <label className="switch">
            <input type="checkbox" defaultChecked aria-label="Public profile enabled" />
            <span className="sl"></span>
          </label>
        </div>
        <div className="share">
          <button className="btn" type="button">Share on X</button>
          <button className="btn" type="button">Share on LinkedIn</button>
          <button className="btn" type="button">Add to résumé</button>
        </div>
      </section>

      <section className="panel">
        <h2 className="h">What's visible</h2>
        {[
          { n: "Total solved", m: "Headline count across platforms", c: true },
          { n: "Difficulty breakdown", m: "Easy / Medium / Hard split", c: true },
          { n: "Topic strengths", m: "Tags and counts", c: true },
          { n: "Submission heatmap", m: "Activity over the last year", c: true },
          { n: "Platform handles", m: "Link to your profiles", c: true },
          { n: "Codeforces rating", m: "Current and peak", c: false },
        ].map((opt, i) => (
          <div key={i} className="opt">
            <div className="ot">
              <div className="n">{opt.n}</div>
              <div className="m">{opt.m}</div>
            </div>
            <label className="switch">
              <input type="checkbox" defaultChecked={opt.c} />
              <span className="sl"></span>
            </label>
          </div>
        ))}
      </section>

      <section className="panel">
        <h2 className="h">Live preview</h2>
        <div className="pcard">
          <div className="pc-top">
            <div className="pc-av">{initial}</div>
            <div className="pc-id">
              <div className="nm">{username}</div>
              <div className="ln">{(origin.replace(/^https?:\/\//, "") || "localhost:3000")}/u/{username}</div>
            </div>
          </div>
          <div className="pc-stats">
            <div className="st"><div className="n">1,248</div><div className="l">Solved</div></div>
            <div className="st"><div className="n">4</div><div className="l">Platforms</div></div>
            <div className="st"><div className="n">148</div><div className="l">Hard</div></div>
            <div className="st"><div className="n">89</div><div className="l">Best streak</div></div>
          </div>
          <div className="pc-foot">
            <span className="pchip"><PlatformChip platformId="leetcode" size="sm" showName={false} variant="ghost" /> 612</span>
            <span className="pchip"><PlatformChip platformId="codeforces" size="sm" showName={false} variant="ghost" /> 341</span>
            <span className="pchip"><PlatformChip platformId="codechef" size="sm" showName={false} variant="ghost" /> 184</span>
            <span className="pchip"><PlatformChip platformId="hackerrank" size="sm" showName={false} variant="ghost" /> 111</span>
          </div>
        </div>
      </section>
    </>
  );
}
