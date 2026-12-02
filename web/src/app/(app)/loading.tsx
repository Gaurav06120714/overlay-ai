import { OverlayLoader } from "@/components/OverlayLoader";

// Route-group loading boundary: shown while a segment inside (app) streams in.
// Branded to match the layout's auth-gate loader so navigation feels seamless.
export default function AppLoading() {
  return <OverlayLoader text="Loading Overlay" />;
}
