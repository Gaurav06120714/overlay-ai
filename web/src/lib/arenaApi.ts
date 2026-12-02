// Client for the Flash Arenas API (web-backend `/api/arenas`).
// Uses the shared apiFetch wrapper (cookies + CSRF + token refresh).

import { apiFetch } from "@/utils/api";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api";

export type ArenaStatus = "draft" | "live" | "ended";

export interface ApiArenaProblem {
  id: string;
  title: string;
  platform: string;
  url: string | null;
  difficulty: string;
  order: number;
}

export interface ApiArenaMember {
  id: string;
  score: number;
  solved: number;
  joinedAt: string;
  user: { id: string; handle: string; displayName: string | null; avatarUrl: string | null };
}

export interface ApiArena {
  id: string;
  ownerId: string;
  name: string;
  joinCode: string;
  platform: string;
  durationMin: number;
  status: ArenaStatus;
  startedAt: string | null;
  endedAt: string | null;
  createdAt: string;
  problems?: ApiArenaProblem[];
  members?: ApiArenaMember[];
  problemCount?: number;
  memberCount?: number;
}

export interface CreateArenaBody {
  name: string;
  platform: string;
  durationMin: number;
}

async function unwrap<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string })?.error || "Request failed");
  return data as T;
}

export async function listArenas(): Promise<ApiArena[]> {
  const res = await apiFetch(`${API_URL}/arenas`, { credentials: "include" });
  const data = await unwrap<{ arenas: ApiArena[] }>(res);
  return data.arenas;
}

export async function getArena(id: string): Promise<ApiArena> {
  const res = await apiFetch(`${API_URL}/arenas/${id}`, { credentials: "include" });
  return unwrap<ApiArena>(res);
}

export async function createArena(body: CreateArenaBody): Promise<ApiArena> {
  const res = await apiFetch(`${API_URL}/arenas`, {
    method: "POST",
    credentials: "include",
    body: JSON.stringify(body),
  });
  return unwrap<ApiArena>(res);
}

/** Join an arena by its 6-digit code. */
export async function joinArena(code: string): Promise<ApiArena> {
  const res = await apiFetch(`${API_URL}/arenas/join`, {
    method: "POST",
    credentials: "include",
    body: JSON.stringify({ code }),
  });
  return unwrap<ApiArena>(res);
}

export async function startArena(id: string): Promise<ApiArena> {
  const res = await apiFetch(`${API_URL}/arenas/${id}/start`, { method: "POST", credentials: "include" });
  return unwrap<ApiArena>(res);
}

/** Finish an arena (owner only) — freezes the board and shows results. */
export async function endArena(id: string): Promise<ApiArena> {
  const res = await apiFetch(`${API_URL}/arenas/${id}/end`, { method: "POST", credentials: "include" });
  return unwrap<ApiArena>(res);
}

export async function leaveArena(id: string): Promise<void> {
  const res = await apiFetch(`${API_URL}/arenas/${id}/leave`, { method: "POST", credentials: "include" });
  await unwrap(res);
}

export async function deleteArena(id: string): Promise<void> {
  const res = await apiFetch(`${API_URL}/arenas/${id}`, { method: "DELETE", credentials: "include" });
  await unwrap(res);
}
