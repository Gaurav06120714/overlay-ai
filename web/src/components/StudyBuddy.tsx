"use client";

// Study Buddy: the chat bubble at the bottom-right of every coding-hub page. Answers study questions only
// (the server's prompt enforces that), knows who you are, and keeps the conversation for this browser tab.
import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import ReactMarkdown from "react-markdown";
import { apiFetch } from "@/utils/api";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api";
const MAX = 2000;
const STORE = "overlay-study-buddy";
type Msg = { role: "user" | "assistant"; content: string; error?: boolean };

const SUGGESTIONS = ["Explain Big-O with an example", "Plan my DSA prep for 4 weeks", "Ask me an HR interview question", "When should I use a heap?"];

export function StudyBuddy({ name }: { name: string }) {
  const first = name.trim().split(/\s+/)[0] || "there";
  const pathname = usePathname(); // the compiler has a status bar at the bottom right: sit above it there
  const [open, setOpen] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);

  // Keep the chat for this tab (not across devices or after closing it).
  useEffect(() => { try { setMsgs(JSON.parse(sessionStorage.getItem(STORE) || "[]")); } catch { /* private mode */ } }, []);
  useEffect(() => { try { sessionStorage.setItem(STORE, JSON.stringify(msgs.slice(-30))); } catch { /* ignore */ } }, [msgs]);
  useEffect(() => { list.current?.scrollTo({ top: list.current.scrollHeight, behavior: "smooth" }); }, [msgs, busy, open]);
  useEffect(() => { if (open) setTimeout(() => input.current?.focus(), 50); }, [open]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [open]);

  async function send(q: string) {
    q = q.trim().slice(0, MAX);
    if (!q || busy) return;
    const next = [...msgs, { role: "user" as const, content: q }];
    setMsgs(next); setText(""); setBusy(true);
    try {
      const res = await apiFetch(`${API_URL}/ai/tutor`, {
        method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: next.filter((m) => !m.error).map(({ role, content }) => ({ role, content })) }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 429) throw new Error("You've asked a lot in a short time. Take a breather and try again in a minute.");
      if (!res.ok) throw new Error(data.error || "Study Buddy couldn't answer. Try again.");
      setMsgs((m) => [...m, { role: "assistant", content: data.reply }]);
    } catch (e) {
      setMsgs((m) => [...m, { role: "assistant", content: (e as Error).message, error: true }]);
    } finally { setBusy(false); }
  }

  return (
    <>
      {!open && (
        <button className={`sb-fab${pathname?.startsWith("/compiler") ? " raised" : ""}`} onClick={() => setOpen(true)} aria-label="Open Study Buddy" title="Study Buddy: ask a study question">
          <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M8 9h8M8 13h5"/></svg>
        </button>
      )}
      {open && (
        <section className="sb-panel" role="dialog" aria-label="Study Buddy">
          <header className="sb-head">
            <div><b>Study Buddy</b><small>Coding, CS subjects, exams and interviews</small></div>
            {msgs.length > 0 && <button className="sb-ghost" onClick={() => setMsgs([])} title="Start a new chat">New</button>}
            <button className="sb-x" onClick={() => setOpen(false)} aria-label="Close">✕</button>
          </header>
          <div className="sb-list" ref={list} aria-live="polite">
            <div className="sb-msg bot">
              <p>Hi {first}! 👋 I&apos;m your Study Buddy. Ask me about coding problems, DSA, CS subjects, exam prep or interviews.</p>
            </div>
            {msgs.length === 0 && (
              <div className="sb-chips">{SUGGESTIONS.map((s) => <button key={s} onClick={() => send(s)}>{s}</button>)}</div>
            )}
            {msgs.map((m, i) => (
              <div key={i} className={`sb-msg ${m.role === "user" ? "me" : "bot"}${m.error ? " err" : ""}`}>
                {m.role === "user" || m.error ? <p>{m.content}</p> : <ReactMarkdown>{m.content}</ReactMarkdown>}
              </div>
            ))}
            {busy && <div className="sb-msg bot"><span className="sb-dots" aria-label="Thinking"><i /><i /><i /></span></div>}
          </div>
          <form className="sb-form" onSubmit={(e) => { e.preventDefault(); send(text); }}>
            <textarea ref={input} rows={1} value={text} maxLength={MAX} placeholder={`Ask a study question, ${first}…`}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(text); } }} aria-label="Your question" />
            <button type="submit" disabled={busy || !text.trim()} aria-label="Send">➤</button>
          </form>
          {text.length > MAX - 200 && <small className="sb-count">{text.length}/{MAX}</small>}
        </section>
      )}
      <style>{`
        .sb-fab { position: fixed; right: 24px; bottom: 24px; z-index: 60; width: 58px; height: 58px; border-radius: 50%; border: 0; cursor: pointer;
          background: var(--brand, #2B45D4); color: #fff; display: grid; place-items: center; box-shadow: 0 10px 28px -8px rgba(43,69,212,.6); transition: transform .15s; }
        .sb-fab:hover { transform: translateY(-2px) scale(1.04); }
        .sb-panel { position: fixed; right: 24px; bottom: 24px; z-index: 60; width: min(400px, calc(100vw - 32px)); height: min(600px, calc(100dvh - 48px));
          display: flex; flex-direction: column; background: #fff; border: 1px solid var(--border, #E0E3E9); border-radius: 18px; overflow: hidden;
          box-shadow: 0 24px 60px -20px rgba(18,21,28,.35); }
        .sb-head { display: flex; align-items: center; gap: 8px; padding: 14px 14px 12px 18px; border-bottom: 1px solid var(--border, #E0E3E9); background: var(--paper, #F5F6F8); }
        .sb-head > div { flex: 1; min-width: 0; } .sb-head b { display: block; font-size: 15px; } .sb-head small { color: var(--muted, #5B6170); font-size: 12px; }
        .sb-x, .sb-ghost { border: 0; background: #ECEEF2; border-radius: 99px; height: 30px; cursor: pointer; font: 600 12px inherit; color: var(--ink, #12151C); }
        .sb-x { width: 30px; } .sb-ghost { padding: 0 12px; }
        .sb-list { flex: 1; overflow-y: auto; padding: 16px; display: flex; flex-direction: column; gap: 10px; }
        .sb-msg { max-width: 88%; padding: 10px 13px; border-radius: 14px; font-size: 14px; line-height: 1.5; overflow-wrap: anywhere; }
        .sb-msg p { margin: 0 0 6px; } .sb-msg p:last-child { margin: 0; } .sb-msg ul, .sb-msg ol { margin: 4px 0; padding-left: 20px; }
        .sb-msg pre { background: #12151C; color: #F5F6F8; padding: 10px; border-radius: 8px; overflow-x: auto; font-size: 12.5px; margin: 6px 0; }
        .sb-msg code { font-family: ui-monospace, Menlo, monospace; font-size: .92em; } .sb-msg :not(pre) > code { background: rgba(18,21,28,.07); padding: 1px 4px; border-radius: 4px; }
        .sb-msg.bot { align-self: flex-start; background: var(--paper, #F5F6F8); color: var(--ink, #12151C); border-bottom-left-radius: 4px; }
        .sb-msg.me { align-self: flex-end; background: var(--brand, #2B45D4); color: #fff; border-bottom-right-radius: 4px; white-space: pre-wrap; }
        .sb-msg.err { background: #FDECEA; color: #B42318; }
        .sb-chips { display: flex; flex-wrap: wrap; gap: 6px; }
        .sb-chips button { border: 1px solid var(--border-2, #C8CDD7); background: #fff; border-radius: 99px; padding: 6px 11px; font: 500 12.5px inherit; cursor: pointer; color: var(--ink, #12151C); }
        .sb-chips button:hover { border-color: var(--brand, #2B45D4); color: var(--brand, #2B45D4); }
        .sb-form { display: flex; gap: 8px; padding: 12px; border-top: 1px solid var(--border, #E0E3E9); }
        .sb-form textarea { flex: 1; resize: none; max-height: 120px; border: 1px solid var(--border-2, #C8CDD7); border-radius: 12px; padding: 10px 12px; font: 14px/1.4 inherit; }
        .sb-form textarea:focus { outline: none; border-color: var(--brand, #2B45D4); }
        .sb-form button { width: 42px; border: 0; border-radius: 12px; background: var(--brand, #2B45D4); color: #fff; font-size: 16px; cursor: pointer; }
        .sb-form button:disabled { opacity: .4; cursor: default; }
        .sb-count { position: absolute; right: 70px; bottom: 4px; font-size: 11px; color: var(--muted, #5B6170); }
        .sb-dots { display: inline-flex; gap: 4px; } .sb-dots i { width: 7px; height: 7px; border-radius: 50%; background: var(--muted, #5B6170); animation: sb-b 1s infinite; }
        .sb-dots i:nth-child(2) { animation-delay: .15s; } .sb-dots i:nth-child(3) { animation-delay: .3s; }
        @keyframes sb-b { 0%, 80%, 100% { opacity: .3; transform: translateY(0); } 40% { opacity: 1; transform: translateY(-3px); } }
        @media (prefers-reduced-motion: reduce) { .sb-dots i { animation: none; } .sb-fab { transition: none; } }
        .sb-fab.raised { bottom: 64px; }
        @media (max-width: 520px) { .sb-panel { right: 8px; left: 8px; bottom: 8px; width: auto; height: calc(100dvh - 16px); } .sb-fab { right: 16px; bottom: 16px; } }
      `}</style>
    </>
  );
}
