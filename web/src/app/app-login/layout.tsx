import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Sign in to Overlay for Mac — Overlay",
  robots: { index: false },
};

export default function AppLoginLayout({ children }: { children: React.ReactNode }) {
  return children;
}
