// Client for the Tournaments API (web-backend `/api/tournaments`).
// Uses the shared apiFetch wrapper (cookies + CSRF + token refresh).

import { apiFetch } from "@/utils/api";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api";

export interface TournamentArena {
  id: string;
  name: string;
  status: string;
  joinCode: string;
  platform: string;
  _count?: { members: number };
}

export interface TournamentMember {
  id: string;
  joinedAt: string;
  user: { id: string; handle: string; displayName: string | null; avatarUrl: string | null };
}

export interface LeaderRow {
  id: string;
  handle: string;
  displayName: string | null;
  avatarUrl: string | null;
  score: number;
  solved: number;
}

export interface ApiTournament {
  id: string;
  ownerId: string;
  name: string;
  joinCode: string;
  createdAt: string;
  members?: TournamentMember[];
  arenas?: TournamentArena[];
  leaderboard?: LeaderRow[];
  memberCount?: number;
  arenaCount?: number;
}

async function unwrap<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string })?.error || "Request failed");
  return data as T;
}

export async function listTournaments(): Promise<ApiTournament[]> {
  const res = await apiFetch(`${API_URL}/tournaments`, { credentials: "include" });
  const data = await unwrap<{ tournaments: ApiTournament[] }>(res);
  return data.tournaments;
}

export async function getTournament(id: string): Promise<ApiTournament> {
  const res = await apiFetch(`${API_URL}/tournaments/${id}`, { credentials: "include" });
  return unwrap<ApiTournament>(res);
}

export async function createTournament(name: string): Promise<ApiTournament> {
  const res = await apiFetch(`${API_URL}/tournaments`, {
    method: "POST",
    credentials: "include",
    body: JSON.stringify({ name }),
  });
  return unwrap<ApiTournament>(res);
}

/** Join a tournament by its 6-digit code. */
export async function joinTournament(code: string): Promise<ApiTournament> {
  const res = await apiFetch(`${API_URL}/tournaments/join`, {
    method: "POST",
    credentials: "include",
    body: JSON.stringify({ code }),
  });
  return unwrap<ApiTournament>(res);
}

/** Owner adds a new arena under the tournament. */
export async function addTournamentArena(
  id: string,
  body: { name: string; platform: string; durationMin: number },
): Promise<ApiTournament> {
  const res = await apiFetch(`${API_URL}/tournaments/${id}/arenas`, {
    method: "POST",
    credentials: "include",
    body: JSON.stringify(body),
  });
  return unwrap<ApiTournament>(res);
}

export async function deleteTournament(id: string): Promise<void> {
  const res = await apiFetch(`${API_URL}/tournaments/${id}`, { method: "DELETE", credentials: "include" });
  await unwrap(res);
}
