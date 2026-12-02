"use client";

import { useEffect, useState } from "react";

/**
 * Shared /auth/me fetcher with in-flight de-duplication and a short cache.
 *
 * Problem being solved: several pages independently called `/auth/me` on mount,
 * so one dashboard visit fired 3+ identical requests. This module guarantees at
 * most ONE network call per TTL window per page load, shared by every consumer.
 *
 * Adoption is incremental — existing direct fetches keep working; migrate a page
 * by swapping its manual fetch for `useAuthUser()`.
 */

export interface AuthUser {
  id?: string;
  handle?: string;
  githubLogin?: string;
  displayName?: string | null;
  email?: string;
  avatarUrl?: string | null;
  [key: string]: unknown;
}

const TTL_MS = 60_000;

let cachedUser: AuthUser | null = null;
let cachedAt = 0;
let inflight: Promise<AuthStatus> | null = null;

/**
 * Outcome of one /auth/me round-trip, shared by every consumer.
 * `reachable` distinguishes "definitely not signed in" from "backend
 * unreachable" so login gates don't bounce users to /login during a cold start.
 */
export interface AuthStatus {
  user: AuthUser | null;
  reachable: boolean;
}

async function fetchMe(): Promise<AuthStatus> {
  const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api";
  try {
    const r = await fetch(`${API_URL}/auth/me`, { credentials: "include" });
    if (!r.ok) return { user: null, reachable: true };
    const d = await r.json();
    // Backend returns { user }; older shapes returned the user object directly.
    const u = (d?.user ?? d) as AuthUser | null;
    cachedUser = u ?? null;
    cachedAt = Date.now();
    return { user: cachedUser, reachable: true };
  } catch {
    return { user: null, reachable: false };
  }
}

/** One shared request per window; concurrent callers join the same promise. */
export function getAuthUserStatus(): Promise<AuthStatus> {
  if (cachedUser && Date.now() - cachedAt < TTL_MS) {
    return Promise.resolve({ user: cachedUser, reachable: true });
  }
  if (!inflight) {
    inflight = fetchMe().finally(() => {
      inflight = null;
    });
  }
  return inflight;
}

/** One shared request per window; concurrent callers join the same promise. */
export function getAuthUser(): Promise<AuthUser | null> {
  return getAuthUserStatus().then((s) => s.user);
}

/** React hook wrapper — re-renders once the (possibly cached) user resolves. */
export function useAuthUser(): { user: AuthUser | null; loading: boolean; refresh: () => Promise<void> } {
  const { user, loading, refresh } = useAuthUserStatus();
  return { user, loading, refresh };
}

/** Same shared request as useAuthUser, plus `reachable` for login-gate decisions. */
export function useAuthUserStatus(): AuthStatus & { loading: boolean; refresh: () => Promise<void> } {
  const [status, setStatus] = useState<AuthStatus>(() =>
    cachedUser && Date.now() - cachedAt < TTL_MS ? { user: cachedUser, reachable: true } : { user: null, reachable: true },
  );
  const [loading, setLoading] = useState<boolean>(status.user === null);

  useEffect(() => {
    let alive = true;
    getAuthUserStatus().then((s) => {
      if (!alive) return;
      setStatus(s);
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, []);

  const refresh = async () => {
    cachedUser = null;
    cachedAt = 0;
    setLoading(true);
    const s = await getAuthUserStatus();
    setStatus(s);
    setLoading(false);
  };

  return { ...status, loading, refresh };
}
