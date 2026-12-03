// Client for the CodeContest AI API (web-backend `/api/ai/*`).
// Backed by our own self-hosted LLM — the frontend just calls these endpoints.

import { apiFetch } from "@/utils/api";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api";

export interface AiProblemInput {
  title: string;
  difficulty?: string;
  statementHtml?: string | null;
  tags?: string[];
}

async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await apiFetch(`${API_URL}${path}`, {
    method: "POST",
    credentials: "include",
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  // Prefer a friendly `message` (e.g. hint-limit reached) over the raw error code.
  if (!res.ok) throw new Error((data as { message?: string; error?: string })?.message || (data as { error?: string })?.error || "AI request failed");
  return data as T;
}

/** Live-contest hint (never a full solution). */
export async function aiHint(problem: AiProblemInput, level: string, code?: string): Promise<string> {
  const data = await post<{ hint: string }>("/ai/hint", { problem, level, code });
  return data.hint;
}

/** Post-contest analysis (full solution allowed). */
export async function aiAnalyze(problem: AiProblemInput, code?: string): Promise<string> {
  const data = await post<{ analysis: string }>("/ai/analyze", { problem, code });
  return data.analysis;
}

/** Server-side chat guard: blocks full-code messages during a live contest. */
export async function aiClassify(text: string): Promise<{ blocked: boolean; reason?: string }> {
  return post<{ blocked: boolean; reason?: string }>("/ai/classify", { text });
}

/** One question to the study tutor (the free AI chain on the server); returns Markdown. */
export async function aiTutor(question: string): Promise<string> {
  const data = await post<{ reply: string }>("/ai/tutor", { messages: [{ role: "user", content: question }] });
  return data.reply;
}

/** Personalised "what should I solve next?" from the user's solving profile. */
export async function aiRecommend(): Promise<{ text: string; model: boolean }> {
  const res = await apiFetch(`${API_URL}/ai/recommend`, { credentials: "include" });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string })?.error || "AI request failed");
  return data as { text: string; model: boolean };
}
