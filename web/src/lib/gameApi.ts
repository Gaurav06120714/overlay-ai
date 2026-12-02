import { apiFetch } from "@/utils/api";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api";

export async function getMy2048(): Promise<{ bestScore: number; bestTile: number; rank: number | null }> {
  const res = await apiFetch(`${API_URL}/games/2048/me`, { credentials: "include" });
  if (!res.ok) throw new Error("Failed to fetch my 2048 score");
  return res.json();
}

export interface ScoreResult {
  bestScore: number;
  bestTile: number;
  coinsAwarded: number;
  totalCoins: number;
  isNewHigh: boolean;
}

export async function submit2048Score(score: number, bestTile: number): Promise<ScoreResult> {
  const res = await apiFetch(`${API_URL}/games/2048/score`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ score, bestTile })
  });
  if (!res.ok) throw new Error("Failed to submit 2048 score");
  return res.json();
}

export interface Wallet {
  coins: number;
  selectedBadge: string | null;
  badges: string[];
}

export async function getWallet(): Promise<Wallet> {
  const res = await apiFetch(`${API_URL}/games/wallet`, { credentials: "include" });
  if (!res.ok) throw new Error("Failed to fetch wallet");
  return res.json();
}

export async function redeemBadge(badgeId: string): Promise<Wallet> {
  const res = await apiFetch(`${API_URL}/games/redeem`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ badgeId }),
  });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || "Failed to redeem badge");
  return res.json();
}

export async function selectBadge(badgeId: string | null): Promise<Wallet> {
  const res = await apiFetch(`${API_URL}/games/select-badge`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ badgeId }),
  });
  if (!res.ok) throw new Error("Failed to select badge");
  return res.json();
}

export async function sendCoins(toHandle: string, amount: number, message?: string): Promise<Wallet> {
  const res = await apiFetch(`${API_URL}/games/send`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ toHandle, amount, message }),
  });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || "Failed to send coins");
  return res.json();
}

export interface CoinLeader {
  handle: string;
  displayName: string | null;
  avatarUrl: string | null;
  coins: number;
  selectedBadge: string | null;
}

export async function getCoinsLeaderboard(): Promise<CoinLeader[]> {
  const res = await apiFetch(`${API_URL}/games/coins-leaderboard`, { credentials: "include" });
  if (!res.ok) throw new Error("Failed to fetch coins leaderboard");
  return res.json();
}

export interface OnlineUser {
  handle: string;
  displayName: string | null;
  avatarUrl: string | null;
  selectedBadge: string | null;
  lastSeenAt: string | null;
}

export async function getOnlineUsers(): Promise<{ online: OnlineUser[]; count: number; everLoggedIn: number }> {
  const res = await apiFetch(`${API_URL}/games/online`, { credentials: "include" });
  if (!res.ok) throw new Error("Failed to fetch online users");
  return res.json();
}

export async function get2048Leaderboard(): Promise<Array<{ handle: string, displayName: string | null, avatarUrl: string | null, bestScore: number, bestTile: number }>> {
  const res = await apiFetch(`${API_URL}/games/2048/leaderboard`, { credentials: "include" });
  if (!res.ok) throw new Error("Failed to fetch 2048 leaderboard");
  return res.json();
}
