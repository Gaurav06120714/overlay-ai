"use client";

import React, { useState } from "react";
import { aiRecommend } from "@/lib/aiApi";
import { AI_ENABLED, AI_COMING_SOON_LABEL } from "@/lib/aiConfig";

/**
 * "AI Coach — what to solve next": on demand, asks the backend for a personalised
 * practice recommendation built from the user's solving profile. Works before the
 * model server is up (the backend returns a keyless heuristic), and lights up with
 * richer advice once our own LLM is running.
 */
export function AiCoachCard() {
  const [text, setText] = useState<string | null>(null);
  const [model, setModel] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    if (!AI_ENABLED) return; // AI not integrated yet — button is a "coming soon" affordance
    setLoading(true);
    setError(null);
    try {
      const res = await aiRecommend();
      setText(res.text);
      setModel(res.model);
    } catch {
      setError("Couldn’t get a recommendation right now. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="panel" aria-label="AI coach">
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <h2 className="h" style={{ margin: 0 }}>
          AI Coach <span className="tag">{AI_ENABLED ? "what to solve next" : "coming soon"}</span>
        </h2>
        <button
          className="btn sm"
          onClick={run}
          disabled={loading || !AI_ENABLED}
          title={AI_ENABLED ? undefined : AI_COMING_SOON_LABEL}
          style={AI_ENABLED ? undefined : { opacity: 0.7 }}
        >
          {loading ? "Thinking…" : !AI_ENABLED ? "Soon" : text ? "Refresh" : "Recommend"}
        </button>
      </div>

      {error && <p style={{ color: "var(--danger, #e5484d)", fontSize: 14, marginTop: 12 }}>{error}</p>}

      {!text && !error && (
        <p style={{ color: "var(--muted)", fontSize: 14, marginTop: 12 }}>
          {AI_ENABLED
            ? "Get a personalised suggestion for what to practice next, based on your solved-problem mix across all connected platforms."
            : "Personalised “what to solve next” recommendations — powered by Overlay’s own model, arriving soon."}
        </p>
      )}

      {text && (
        <div style={{ marginTop: 12 }}>
          {/* Recommendation is short markdown-ish text; render line-by-line for lightweight bold + bullets. */}
          {text.split("\n").map((line, i) => {
            const t = line.trim();
            if (!t) return <div key={i} style={{ height: 6 }} />;
            const bullet = t.startsWith("- ");
            const body = bullet ? t.slice(2) : t;
            const html = body.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
            return (
              <p
                key={i}
                style={{ fontSize: 14, lineHeight: 1.5, margin: "2px 0", paddingLeft: bullet ? 16 : 0, color: "var(--ink, inherit)" }}
              >
                {bullet ? "• " : ""}
                <span dangerouslySetInnerHTML={{ __html: html }} />
              </p>
            );
          })}
          <p style={{ fontSize: 12, color: "var(--muted)", marginTop: 10 }}>
            {model ? "Powered by Overlay’s own model." : "Heuristic suggestion — richer advice once our model server is live."}
          </p>
        </div>
      )}
    </section>
  );
}
