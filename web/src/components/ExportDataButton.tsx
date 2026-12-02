"use client";

import React, { useState } from "react";
import { ProGate } from "@/components/ProGate";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api";

/**
 * Pro-only "Export my data" — downloads the user's aggregated stats as JSON.
 * Wrapped in <ProGate>, so free users see the Pro upsell instead of the button.
 */
export function ExportDataButton() {
  const [busy, setBusy] = useState(false);

  async function exportData() {
    setBusy(true);
    try {
      const res = await fetch(`${API_URL}/stats`, { credentials: "include" });
      const data = res.ok ? await res.json() : { error: "unavailable" };
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `overlay-export-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setBusy(false);
    }
  }

  return (
    <ProGate feature="Export data">
      <button className="btn" onClick={exportData} disabled={busy}>
        {busy ? "Exporting…" : "⬇ Export my data"}
      </button>
    </ProGate>
  );
}
