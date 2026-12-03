"use client";

// The sign-in moment, built on the name "Overlay": two layers slide in and overlap into the half-filled
// Overlay mark, then your name is written underneath while a cobalt layer passes over it.
// phase "signing" loops the layers while the server answers; phase "welcome" plays once with the name.
export function WelcomeOverlay({ phase, name }: { phase: "signing" | "welcome"; name?: string }) {
  const first = (name || "").trim().split(/\s+/)[0] || "";
  const letters = Array.from(first);
  return (
    <div className={`wo wo-${phase}`} role="status" aria-live="polite">
      <div className="wo-stage" aria-hidden="true">
        <span className="wo-layer wo-a" />
        <span className="wo-layer wo-b" />
        <span className="wo-ring" />
      </div>

      {phase === "welcome" ? (
        <div className="wo-copy">
          <p className="wo-hi">Welcome{first ? "," : ""}</p>
          {first && (
            <h1 className="wo-name" aria-label={first}>
              {letters.map((ch, i) => (
                <span key={i} style={{ animationDelay: `${0.55 + i * 0.05}s` }}>{ch}</span>
              ))}
              <i className="wo-sweep" />
            </h1>
          )}
          <p className="wo-sub">Opening your dashboard</p>
        </div>
      ) : (
        <div className="wo-copy"><p className="wo-sub wo-wait">Signing you in</p></div>
      )}

      <style>{`
        .wo { position: fixed; inset: 0; z-index: 1000; display: flex; flex-direction: column; align-items: center;
          justify-content: center; gap: 28px; background: #F5F6F8; z-index: 100000; animation: wo-in .35s ease both; }
        .wo-stage { position: relative; width: 96px; height: 96px; }
        .wo-layer { position: absolute; top: 0; width: 96px; height: 96px; border-radius: 50%; }
        .wo-a { left: 0; background: #12151C; clip-path: inset(0 50% 0 0); }
        .wo-b { left: 0; border: 4px solid #12151C; box-sizing: border-box; background: rgba(43,69,212,.10); }
        .wo-ring { position: absolute; inset: -10px; border-radius: 50%; border: 2px solid rgba(43,69,212,.35);
          opacity: 0; }
        /* signing: the two halves drift apart and back together, like layers being lined up */
        .wo-signing .wo-a { animation: wo-drift-a 1.6s cubic-bezier(.65,0,.35,1) infinite; }
        .wo-signing .wo-b { animation: wo-drift-b 1.6s cubic-bezier(.65,0,.35,1) infinite; }
        .wo-signing .wo-ring { animation: wo-pulse 1.6s ease-out infinite; }
        /* welcome: the layers arrive from either side and lock into the mark, a ring ripples out */
        .wo-welcome .wo-a { animation: wo-enter-a .6s cubic-bezier(.2,.8,.2,1) both; }
        .wo-welcome .wo-b { animation: wo-enter-b .6s cubic-bezier(.2,.8,.2,1) both; }
        .wo-welcome .wo-ring { animation: wo-pulse .9s .45s ease-out both; }
        .wo-copy { text-align: center; min-height: 112px; }
        .wo-hi { margin: 0; font: 500 17px/1.3 var(--font-body, inherit); color: #5B6270; opacity: 0;
          animation: wo-up .5s .35s ease both; }
        .wo-name { position: relative; display: inline-block; margin: 4px 0 10px; overflow: hidden;
          font: 700 clamp(40px, 7vw, 64px)/1.1 var(--font-display, inherit); letter-spacing: -.03em; color: #12151C; }
        .wo-name span { display: inline-block; opacity: 0; transform: translateY(.45em); animation: wo-letter .5s cubic-bezier(.2,.8,.2,1) both; }
        .wo-sweep { position: absolute; inset: 0; background: linear-gradient(100deg, transparent 0%, rgba(43,69,212,.85) 35%, rgba(43,69,212,.85) 65%, transparent 100%);
          mix-blend-mode: screen; transform: translateX(-120%); animation: wo-sweep .9s .9s cubic-bezier(.5,0,.2,1) both; }
        .wo-sub { margin: 0; font: 500 14px/1.4 var(--font-body, inherit); color: #8A909C; opacity: 0; animation: wo-up .5s 1s ease both; }
        .wo-wait { animation-delay: .1s; }
        .wo-wait::after { content: ""; display: inline-block; width: 1.2em; text-align: left; animation: wo-dots 1.2s steps(4) infinite; }
        @keyframes wo-in { from { opacity: 0; } to { opacity: 1; } }
        @keyframes wo-drift-a { 0%, 100% { transform: translateX(0); } 50% { transform: translateX(-14px); } }
        @keyframes wo-drift-b { 0%, 100% { transform: translateX(0); } 50% { transform: translateX(14px); } }
        @keyframes wo-enter-a { from { transform: translateX(-70px); opacity: 0; } to { transform: none; opacity: 1; } }
        @keyframes wo-enter-b { from { transform: translateX(70px); opacity: 0; } to { transform: none; opacity: 1; } }
        @keyframes wo-pulse { 0% { opacity: .9; transform: scale(.85); } 100% { opacity: 0; transform: scale(1.35); } }
        @keyframes wo-up { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
        @keyframes wo-letter { to { opacity: 1; transform: none; } }
        @keyframes wo-sweep { to { transform: translateX(120%); } }
        @keyframes wo-dots { 0% { content: ""; } 25% { content: "."; } 50% { content: ".."; } 75% { content: "..."; } }
        @media (prefers-reduced-motion: reduce) {
          .wo, .wo *, .wo-name span { animation: none !important; opacity: 1 !important; transform: none !important; }
          .wo-sweep, .wo-ring { display: none; }
        }
      `}</style>
    </div>
  );
}

/** How long the welcome plays before moving on (a little longer for long names). */
export const welcomeDuration = (name?: string) =>
  typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    ? 600
    : 1900 + Math.min(((name || "").trim().split(/\s+/)[0] || "").length, 12) * 50;
