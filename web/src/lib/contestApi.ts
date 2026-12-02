// Client for the CodeContest CRUD API (web-backend `/api/contests`).
// Uses the shared apiFetch wrapper (cookies + CSRF + token refresh).

import { apiFetch } from "@/utils/api";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api";

export type ContestStatus = "draft" | "live" | "ended";

export interface ApiContestProblem {
  id: string;
  title: string;
  platform: string;
  url: string | null;
  difficulty: string;
  statementHtml: string | null;
  order: number;
}

export interface ApiParticipant {
  id: string;
  score: number;
  solved: number;
  joinedAt: string;
  user: { id: string; handle: string; displayName: string | null; avatarUrl: string | null };
}

export interface ApiContest {
  id: string;
  name: string;
  joinCode: string;
  platform: string;
  durationMin: number;
  difficulty: string;
  status: ContestStatus;
  invites: string[];
  startedAt: string | null;
  endedAt: string | null;
  createdAt: string;
  updatedAt: string;
  problems?: ApiContestProblem[];
  participants?: ApiParticipant[];
  problemCount?: number;
  participantCount?: number;
}

export interface CreateContestBody {
  name: string;
  platform: string;
  durationMin: number;
  difficulty: string;
  invites: string[];
  problems: Array<{ url?: string; title?: string; platform?: string; difficulty?: string }>;
}

async function unwrap<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string })?.error || "Request failed");
  return data as T;
}

export async function listContests(): Promise<ApiContest[]> {
  const res = await apiFetch(`${API_URL}/contests`, { credentials: "include" });
  const data = await unwrap<{ contests: ApiContest[] }>(res);
  return data.contests;
}

export async function createContest(body: CreateContestBody): Promise<ApiContest> {
  const res = await apiFetch(`${API_URL}/contests`, {
    method: "POST",
    credentials: "include",
    body: JSON.stringify(body),
  });
  return unwrap<ApiContest>(res);
}

export async function deleteContest(id: string): Promise<void> {
  const res = await apiFetch(`${API_URL}/contests/${id}`, { method: "DELETE", credentials: "include" });
  await unwrap(res);
}

/** Join a contest by its 6-digit code. */
export async function joinContest(code: string): Promise<ApiContest> {
  const res = await apiFetch(`${API_URL}/contests/join`, {
    method: "POST",
    credentials: "include",
    body: JSON.stringify({ code }),
  });
  return unwrap<ApiContest>(res);
}
