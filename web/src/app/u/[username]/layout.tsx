import type { Metadata } from "next";

// Server-side fetch: needs an absolute address. In production INTERNAL_API_URL points at the API in the same
// container (NEXT_PUBLIC_API_URL is the browser's relative "/api", which Node can't fetch).
const API_URL = process.env.INTERNAL_API_URL || process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api";

type Props = { params: Promise<{ username: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { username } = await params;

  let displayName = username;
  let description = `View ${username}'s competitive programming profile on Overlay.`;
  let totalSolved: number | undefined;
  let platformCount = 0;

  try {
    const res = await fetch(`${API_URL}/public/${username}`, {
      next: { revalidate: 900 }, // ISR: revalidate every 15 min
    });

    if (res.ok) {
      const data = await res.json();
      displayName = data?.user?.displayName || username;
      totalSolved = data?.stats?.totalSolved;
      platformCount = Object.keys(data?.stats?.platforms || {}).length;

      if (totalSolved !== undefined && totalSolved > 0) {
        description = `${displayName} has solved ${totalSolved.toLocaleString()} problems across ${platformCount} platform${platformCount !== 1 ? "s" : ""} on Overlay.`;
      } else {
        description = `${displayName}'s competitive programming profile on Overlay — LeetCode, Codeforces, CodeChef & HackerRank stats in one place.`;
      }
    }
  } catch {
    // API unreachable — use fallback metadata
  }

  const title = `${displayName} — Overlay Profile`;

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      type: "profile",
      url: `${process.env.NEXT_PUBLIC_APP_URL || "https://overlayai.dev"}/u/${username}`,
      siteName: "Overlay",
    },
    twitter: {
      card: "summary",
      title,
      description,
    },
  };
}

export default function PublicProfileLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return <>{children}</>;
}
