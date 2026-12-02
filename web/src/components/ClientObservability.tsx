"use client";

import { useEffect } from "react";
import { initObservability } from "@/lib/observability";

/** Mounts once on the client to install env-gated FE error reporting. Renders nothing. */
export function ClientObservability() {
  useEffect(() => {
    initObservability();
  }, []);
  return null;
}
