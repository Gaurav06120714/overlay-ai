"use client";

import React, { useCallback, useEffect, useState } from "react";
import { RewardsHeader } from "@/components/RewardsNav";
import { getWallet, sendCoins, type Wallet } from "@/lib/gameApi";

export default function GiftPage() {
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [toHandle, setToHandle] = useState("");
  const [amount, setAmount] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const refresh = useCallback(async () => {
    try { setWallet(await getWallet()); } catch { /* not signed in */ }
  }, []);
  useEffect(() => { refresh(); }, [refresh]);

  const doSend = async () => {
    setError(""); setNotice("");
    const amt = parseInt(amount, 10);
    const to = toHandle.trim().replace(/^@/, "");
    if (!to || !Number.isFinite(amt) || amt <= 0) { setError("Enter a handle and a positive amount."); return; }
    setBusy(true);
    try {
      const w = await sendCoins(to, amt, message.trim() || undefined);
      setWallet(w);
      window.dispatchEvent(new Event("cv:coins-updated"));
      setNotice(`Sent 🪙 ${amt.toLocaleString()} to @${to}${message.trim() ? " with your message" : ""}.`);
      setToHandle(""); setAmount(""); setMessage("");
    } catch (e) { setError(e instanceof Error ? e.message : "Send failed"); }
    finally { setBusy(false); }
  };

  return (
    <div style={{ width: "100%", maxWidth: 1040, margin: "0 auto", padding: "6px 2px 40px" }}>
      <RewardsHeader title="Gift coins" subtitle="Send coins to a friend you follow (or who follows you). They get a notification with your message." coins={wallet?.coins ?? null} />

      <div style={{ maxWidth: 560 }}>
      {error && <div style={{ marginBottom: 12, padding: "9px 13px", borderRadius: 9, background: "#fef2f2", color: "#b91c1c", fontSize: 13.5 }}>{error}</div>}
      {notice && <div style={{ marginBottom: 12, padding: "9px 13px", borderRadius: 9, background: "#eafaf0", color: "#1a7a45", fontSize: 13.5 }}>{notice}</div>}

      <div style={{ background: "var(--card,#fff)", border: "1px solid var(--border)", borderRadius: 14, padding: 18 }}>
        <label style={labelStyle}>Send to</label>
        <input value={toHandle} onChange={(e) => setToHandle(e.target.value)} placeholder="@handle" style={inputStyle} />
        <label style={{ ...labelStyle, marginTop: 12 }}>Amount</label>
        <input value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d]/g, ""))} placeholder="0" inputMode="numeric" style={inputStyle} />
        <label style={{ ...labelStyle, marginTop: 12 }}>Message <span style={{ color: "var(--faint,#a89f92)", fontWeight: 400 }}>(optional)</span></label>
        <textarea value={message} onChange={(e) => setMessage(e.target.value.slice(0, 200))} placeholder="Add a note…" rows={3} style={{ ...inputStyle, resize: "vertical", fontFamily: "inherit" }} />
        <div style={{ textAlign: "right", fontSize: 11.5, color: "var(--faint,#a89f92)", marginTop: 3 }}>{message.length}/200</div>
        <button onClick={doSend} disabled={busy} style={{ marginTop: 14, width: "100%", padding: "12px", borderRadius: 11, border: "none", background: "var(--brand,#2B45D4)", color: "#fff", fontWeight: 800, fontSize: 15, cursor: busy ? "default" : "pointer" }}>
          {busy ? "Sending…" : "Send gift"}
        </button>
      </div>
      </div>
    </div>
  );
}

const labelStyle: React.CSSProperties = { display: "block", fontSize: 13, fontWeight: 700, marginBottom: 6, color: "var(--ink-2,#3a392f)" };
const inputStyle: React.CSSProperties = { width: "100%", border: "1px solid var(--border-2)", borderRadius: 11, padding: "11px 14px", font: "inherit", fontSize: 14.5, outline: "none", background: "var(--paper,#faf8f4)", color: "var(--ink)" };
