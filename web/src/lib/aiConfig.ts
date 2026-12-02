// Single switch for all AI features in the web app.
//
// The AI endpoints (/ai/hint, /ai/analyze, /ai/recommend, /ai/explain) already exist
// and return graceful mock output. But until we stand up our OWN model server
// (OWN_LLM_PLAN.md), the AI buttons should be VISIBLE but non-active — a "coming soon"
// affordance — so the UI is ready and turning AI on later is a one-line env change:
//
//   NEXT_PUBLIC_AI_ENABLED=true   → buttons call the real endpoints
//   (unset / false)               → buttons render as "coming soon"
export const AI_ENABLED = process.env.NEXT_PUBLIC_AI_ENABLED === "true";

// Shown in tooltips / placeholders while AI is not yet integrated.
export const AI_COMING_SOON_LABEL = "AI is coming soon — we're training our own model.";
