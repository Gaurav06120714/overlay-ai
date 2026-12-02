// Client for the roadmap API (web-backend `/api/roadmap`). Uses apiFetch (CSRF + refresh).
import { apiFetch } from "@/utils/api";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api";

export type SheetProblem = { key: string; title: string; difficulty?: "easy" | "med" | "hard"; tag?: string; links?: { label: string; url: string }[] };
export type SheetTopic = { title: string; problems: SheetProblem[] };
export type SheetStep = { title: string; topics: SheetTopic[] };
export type Sheet = { level: string; title: string; blurb: string; steps: SheetStep[] };

export type LevelInfo = { id: string; title: string; total: number; gated: boolean; locked: boolean };
export type SheetMeta = { id: string; title: string; author: string; description: string; totalProblems: number; leveled: boolean };
export type Overview = {
  profile: { prefLang: string; level: string; unlockedLevels: string[]; activeSheet: string };
  levels: LevelInfo[];
  sheets: SheetMeta[];
  progress: string[];
};

export type GatePublic = {
  level: string;
  mcqs: { key: string; q: string; options: string[] }[];
  coding: { key: string; title: string; prompt: string };
};
export type GateResult = { passed: boolean; score: number; max: number; mcqCorrect: number; codePass: boolean; codeDetail: string; threshold: number };

async function j<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error((data as { message?: string; error?: string }).message || (data as { error?: string }).error || "Request failed"), { status: res.status, body: data });
  return data as T;
}

export const roadmapApi = {
  overview: () => apiFetch(`${API_URL}/roadmap`).then((r) => j<Overview>(r)),
  setProfile: (prefLang: string, level: string, activeSheet?: string) =>
    apiFetch(`${API_URL}/roadmap/profile`, { method: "POST", body: JSON.stringify({ prefLang, level, activeSheet }) }).then((r) => j<Overview["profile"]>(r)),
  fetchSheets: () => apiFetch(`${API_URL}/roadmap/sheets`).then((r) => j<{ sheets: SheetMeta[] }>(r)),
  sheet: (level: string) => apiFetch(`${API_URL}/roadmap/sheet/${level}`).then((r) => j<{ sheet: Sheet }>(r)),
  toggle: (itemKey: string, done: boolean) =>
    apiFetch(`${API_URL}/roadmap/progress`, { method: "POST", body: JSON.stringify({ itemKey, done }) }).then((r) => j<{ itemKey: string; done: boolean }>(r)),
  gate: (level: string) => apiFetch(`${API_URL}/roadmap/gate/${level}`).then((r) => j<{ gate: GatePublic }>(r)),
  submitGate: (level: string, mcqAnswers: number[], code: string, lang: string) =>
    apiFetch(`${API_URL}/roadmap/gate/${level}`, { method: "POST", body: JSON.stringify({ mcqAnswers, code, lang }) }).then((r) => j<GateResult>(r)),
};
