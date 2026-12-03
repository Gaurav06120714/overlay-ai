// Single switch for all AI features in the web app. The /ai/* endpoints run on the server's
// free AI chain (Groq, Gemini, NVIDIA, OpenRouter…), so AI is on unless the build sets
// NEXT_PUBLIC_AI_ENABLED=false, which turns the buttons back into "coming soon".
export const AI_ENABLED = process.env.NEXT_PUBLIC_AI_ENABLED !== "false";

// Shown in tooltips / placeholders while AI is switched off.
export const AI_COMING_SOON_LABEL = "AI is switched off right now.";
