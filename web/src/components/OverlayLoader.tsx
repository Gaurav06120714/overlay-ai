"use client";

// Branded loading state built from the Overlay mark: the half-filled circle turns like a moon phase while a
// translucent cobalt layer glides across the tile (an overlay passing over), and the text's dots ripple.
// Used wherever a page's data is loading.
export function OverlayLoader({ text = "Loading" }: { text?: string }) {
  return (
    <div className="ol-wrap" role="status" aria-live="polite">
      <div className="ol-tile" aria-hidden="true">
        <svg viewBox="0 0 64 64" className="ol-mark">
          <rect width="64" height="64" rx="16" fill="#12151C" />
          <circle cx="32" cy="32" r="16" fill="none" stroke="#F5F6F8" strokeWidth="3.5" className="ol-ring" />
          <g className="ol-phase">
            <path d="M32 16a16 16 0 0 0 0 32z" fill="#F5F6F8" />
          </g>
        </svg>
        <span className="ol-layer" />
        <span className="ol-shadow" />
      </div>
      <div className="ol-text">
        {text}
        <span className="ol-dots"><i>.</i><i>.</i><i>.</i></span>
      </div>

      <style>{`
        .ol-wrap { display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 70vh; gap: 22px; }
        .ol-tile { position: relative; width: 84px; height: 84px; border-radius: 22px; overflow: hidden;
          box-shadow: 0 18px 40px -18px rgba(18,21,28,.55); animation: ol-float 2.4s ease-in-out infinite; }
        .ol-mark { display: block; width: 100%; height: 100%; }
        .ol-phase { transform-origin: 32px 32px; animation: ol-turn 2.4s cubic-bezier(.65,0,.35,1) infinite; }
        .ol-ring { stroke-dasharray: 101; stroke-dashoffset: 0; animation: ol-draw 2.4s ease-in-out infinite; }
        .ol-layer { position: absolute; inset: 0; border-radius: inherit;
          background: linear-gradient(115deg, transparent 20%, rgba(43,69,212,.55) 45%, rgba(120,140,240,.35) 55%, transparent 80%);
          mix-blend-mode: screen; transform: translateX(-110%); animation: ol-glide 2.4s cubic-bezier(.45,0,.2,1) infinite; }
        .ol-shadow { position: absolute; left: 12%; right: 12%; bottom: -14px; height: 10px; border-radius: 50%;
          background: rgba(18,21,28,.18); filter: blur(6px); }
        .ol-text { color: var(--muted); font-size: 14px; font-weight: 600; letter-spacing: .01em; }
        .ol-dots i { font-style: normal; display: inline-block; animation: ol-dot 1.2s ease-in-out infinite; }
        .ol-dots i:nth-child(2) { animation-delay: .15s; } .ol-dots i:nth-child(3) { animation-delay: .3s; }
        @keyframes ol-turn { 0% { transform: rotate(0deg); } 50% { transform: rotate(180deg); } 100% { transform: rotate(360deg); } }
        @keyframes ol-draw { 0%, 100% { stroke-dashoffset: 0; } 50% { stroke-dashoffset: 40; } }
        @keyframes ol-glide { 0% { transform: translateX(-110%); } 60%, 100% { transform: translateX(110%); } }
        @keyframes ol-float { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-5px); } }
        @keyframes ol-dot { 0%, 60%, 100% { transform: translateY(0); opacity: .45; } 30% { transform: translateY(-4px); opacity: 1; } }
        @media (prefers-reduced-motion: reduce) {
          .ol-tile, .ol-phase, .ol-ring, .ol-layer, .ol-dots i { animation: none; }
          .ol-layer { display: none; }
        }
      `}</style>
    </div>
  );
}
