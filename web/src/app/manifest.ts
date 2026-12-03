import type { MetadataRoute } from "next";

// Makes overlayai.dev installable ("Install Overlay" in Chrome/Edge, "Add to Home Screen" on phones).
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Overlay",
    short_name: "Overlay",
    description: "Interview practice with free AI feedback, your coding stats in one place, and your progress over time.",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    background_color: "#F5F6F8",
    theme_color: "#F5F6F8",
    icons: [
      { src: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
      { src: "/overlay-icon.png", sizes: "512x512", type: "image/png", purpose: "any" },
    ],
    shortcuts: [
      { name: "Practise an interview", url: "/app#interview" },
      { name: "Interviews", url: "/interviews" },
      { name: "Coding hub", url: "/coding-hub" },
    ],
  };
}
