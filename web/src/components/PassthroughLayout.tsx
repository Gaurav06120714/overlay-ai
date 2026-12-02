// Shared no-op layout body for route segments that only exist to attach a
// per-page `metadata` export (their page.tsx is a client component and can't
// export metadata itself — see e.g. app/(app)/dashboard/layout.tsx).
export function PassthroughLayout({ children }: { children: React.ReactNode }) {
  return children;
}
