// Ownership-verification enforcement for PUBLIC surfaces
// (docs/PLATFORM_OWNERSHIP_VERIFICATION.md — Phase 4 enforcement).
//
// Rule: unverified connections are excluded from public aggregation by default
// (a typed handle could be someone else's — impersonation risk on the
// shareable profile). Back-compat guard: a user who has connections but NONE
// verified keeps today's behaviour (everything included) so legacy public
// profiles never silently empty out; the payload instead carries an
// `unverified: true` notice flag for the frontend to render. Private surfaces
// (own dashboard/analytics/settings) are unaffected and always see everything.

export interface PublicConnectionLike {
  platform: string;
  username: string;
  verified?: boolean | null;
  verifiedAt?: Date | null;
}

export interface PublicVisibilityResult<T> {
  /** Connections whose stats/topics may appear on the public profile. */
  included: T[];
  /** Connections withheld from the public profile under the rule above. */
  excluded: T[];
  /** True when legacy mode kept unverified data public (notice banner). */
  unverified: boolean;
}

export function filterConnectionsForPublic<T extends PublicConnectionLike>(
  connections: readonly T[],
): PublicVisibilityResult<T> {
  if (connections.length === 0) {
    return { included: [], excluded: [], unverified: false };
  }

  const included = connections.filter((c) => c.verified === true);
  if (included.length === 0) {
    // Legacy user: connected but never verified anything — keep current
    // behaviour and let the frontend show a "pending verification" notice.
    return { included: [...connections], excluded: [], unverified: true };
  }

  return {
    included,
    excluded: connections.filter((c) => c.verified !== true),
    unverified: false,
  };
}
