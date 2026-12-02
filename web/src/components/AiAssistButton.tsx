"use client";

import React, { useState } from "react";
import { AI_ENABLED, AI_COMING_SOON_LABEL } from "@/lib/aiConfig";

interface AiAssistButtonProps {
  /** Button label, e.g. "AI Insights", "Explain solution". */
  label: string;
  /** What to run when AI is enabled. Ignored while AI is in "coming soon" mode. */
  onRun?: () => void | Promise<void>;
  /** Optional smaller variant for inline placement. */
  size?: "sm" | "md";
  className?: string;
}

/**
 * A consistent AI entry-point button used across the app. While
 * NEXT_PUBLIC_AI_ENABLED is off, it renders as a visible but inert "coming soon"
 * affordance (so the UI is ready and users see the roadmap). When AI is turned on,
 * the same button runs `onRun` (which calls the existing /ai/* endpoints).
 *
 * This lets us ship the AI UI now and integrate our own model later with a single
 * env flag — no re-layout, no dead buttons.
 */
export function AiAssistButton({ label, onRun, size = "md", className }: AiAssistButtonProps) {
  const [hint, setHint] = useState(false);
  const cls = `btn ${size === "sm" ? "sm " : ""}${className ?? ""}`.trim();

  if (!AI_ENABLED) {
    return (
      <span style={{ position: "relative", display: "inline-flex" }}>
        <button
          type="button"
          className={cls}
          onClick={() => setHint((v) => !v)}
          aria-disabled="true"
          title={AI_COMING_SOON_LABEL}
          style={{ opacity: 0.7 }}
        >
          ✨ {label}
          <span
            style={{
              marginLeft: 6,
              fontSize: 10,
              fontWeight: 700,
              padding: "1px 6px",
              borderRadius: 999,
              border: "1px solid var(--border)",
              color: "var(--muted)",
            }}
          >
            SOON
          </span>
        </button>
        {hint && (
          <span
            role="status"
            style={{
              position: "absolute",
              top: "calc(100% + 6px)",
              left: 0,
              zIndex: 10,
              fontSize: 12,
              color: "var(--muted)",
              background: "var(--card)",
              border: "1px solid var(--border)",
              borderRadius: 8,
              padding: "6px 10px",
              whiteSpace: "nowrap",
            }}
          >
            {AI_COMING_SOON_LABEL}
          </span>
        )}
      </span>
    );
  }

  return (
    <button type="button" className={cls} onClick={() => onRun?.()}>
      ✨ {label}
    </button>
  );
}
