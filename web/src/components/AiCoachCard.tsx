"use client";

import React, { useState } from "react";
import ReactMarkdown from "react-markdown";
import { aiRecommend } from "@/lib/aiApi";
import { AI_ENABLED, AI_COMING_SOON_LABEL } from "@/lib/aiConfig";

/**
 * "AI Coach — what to solve next": on demand, asks the backend for a personalised
 * practice recommendation built from the user's solving profile (free AI chain on the
 * server; a simple rule-based suggestion if every AI service is busy).
 */
export function AiCoachCard() {
  const [text, setText] = useState<string | null>(null);
  const [model, setModel] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    if (!AI_ENABLED) return;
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
    <section className="panel ai-coach" aria-label="AI coach">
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
            ? "Get a personalised suggestion for what to practise next, based on your solved-problem mix across all connected platforms."
            : AI_COMING_SOON_LABEL}
        </p>
      )}

      {text && (
        <div style={{ marginTop: 12, fontSize: 14, lineHeight: 1.55 }}>
          <ReactMarkdown>{text}</ReactMarkdown>
          <p style={{ fontSize: 12, color: "var(--muted)", marginTop: 10 }}>
            {model ? "Powered by Overlay AI." : "Quick rule-based suggestion — the AI was busy, tap Refresh in a minute for fuller advice."}
          </p>
        </div>
      )}
      <style>{`.ai-coach p { margin: 4px 0; } .ai-coach ul, .ai-coach ol { margin: 4px 0; padding-left: 20px; } .ai-coach ol { list-style: decimal; } .ai-coach ul { list-style: disc; } .ai-coach li { margin: 4px 0; } .ai-coach h1, .ai-coach h2:not(.h), .ai-coach h3 { font-size: 15px; margin: 10px 0 4px; }`}</style>
    </section>
  );
}
