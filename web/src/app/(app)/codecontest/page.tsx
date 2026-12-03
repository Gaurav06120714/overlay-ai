"use client";

/*
 * CodeContest — contests, the live room (realtime chat, leaderboard, in-browser judge),
 * friend comparison from public profiles, and the AI assistant (the server's free AI chain).
 * The shell (sidebar/topbar) comes from the (app) layout.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import styles from "./codecontest.module.css";
import { listContests, createContest, deleteContest, joinContest, type ApiContest } from "@/lib/contestApi";
import { aiHint, aiTutor, aiClassify } from "@/lib/aiApi";
import { apiFetch } from "@/utils/api";
import { runCode as execCode, type CaseResult, type TestCase } from "@/lib/codeRunner";
import { getSocket, fetchSocketToken, resolveSocketOrigin, type LeaderRow, type ChatEvent } from "@/lib/roomSocket";

type View = "dash" | "create" | "join" | "live" | "history" | "compare" | "analysis" | "ai";
type PlatKey = "cv" | "lc" | "cf" | "cc" | "hr";
type Problem = { n: string; d: "easy" | "med" | "hard"; plat: PlatKey; url?: string; stmt?: string; tests?: TestCase[] };
type ChatMsg = { who: "me" | "ai" | "them"; label?: string | null; text: string; md?: boolean };
type PublicStats = { user: { handle: string; displayName: string | null }; stats?: { totalSolved?: number; totalContests?: number; platforms?: Record<string, { total?: number; easy?: number; medium?: number; hard?: number; rating?: number; accuracy?: number }> } };
const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api";

const AVCOL = [
  "linear-gradient(135deg,var(--brand),var(--rose))",
  "linear-gradient(135deg,var(--blue),var(--green))",
  "linear-gradient(135deg,var(--amber),var(--brand))",
  "linear-gradient(135deg,var(--green),#0f7a48)",
];
const platName: Record<PlatKey, string> = { cv: "Overlay", lc: "LeetCode", cf: "Codeforces", cc: "CodeChef", hr: "HackerRank" };
// `.cc` is the wrapper class, so the CodeChef platform badge uses `cc-p`.
const platCls: Record<PlatKey, string> = { cv: "cv", lc: "lc", cf: "cf", cc: "cc-p", hr: "hr" };
const platAbbr: Record<PlatKey, string> = { cv: "CV", lc: "LC", cf: "CF", cc: "CC", hr: "HR" };
// Real platform logos (public/logos/<file>.svg); cv (Overlay mixed) keeps the monogram.
const platLogo: Record<PlatKey, string | null> = { cv: null, lc: "leetcode", cf: "codeforces", cc: "codechef", hr: "hackerrank" };

// Platform badge: shows the real logo, falling back to the coloured monogram.
function PlatIcon({ k, size = 20 }: { k: PlatKey; size?: number }) {
  const [ok, setOk] = useState(true);
  const file = platLogo[k];
  if (file && ok) {
     
    return <img src={`/logos/${file}.svg`} alt={platName[k]} width={size} height={size} style={{ width: size, height: size, borderRadius: 4, objectFit: "contain", flexShrink: 0 }} onError={() => setOk(false)} />;
  }
  return <span className={`plat ${platCls[k]}`} style={{ width: size, height: size, fontSize: size <= 16 ? 8 : 9 }}>{platAbbr[k]}</span>;
}

const STMT: Record<string, string> = {
  "Number of Islands": `Given an <b>m × n</b> 2D binary grid of '1' (land) and '0' (water), <b>return the number of islands</b>. An island is surrounded by water and formed by connecting adjacent land cells horizontally or vertically.<pre>Input:  [["1","1","0"],["1","0","0"],["0","0","1"]]\nOutput: 2</pre><b>Constraints:</b> 1 ≤ m, n ≤ 300.`,
};
const defaultStmt = (name: string) =>
  STMT[name] ||
  `Solve <b>${name}</b>. Read the full statement on the source platform, write your solution below, and Submit to get a verdict. Examples and constraints appear here once the link is fetched.<pre>Input:  ...\nOutput: ...</pre>`;

// Extract sample Input/Output pairs from a statement into runnable test cases
// (stdin → expected stdout). Real "actual code running" against what we can see.
function parseTests(stmt?: string): TestCase[] {
  if (!stmt) return [];
  const text = stmt.replace(/<br\s*\/?>(?=)/gi, "\n").replace(/<[^>]+>/g, "\n");
  const tests: TestCase[] = [];
  const re = /Input:\s*([\s\S]*?)\s*Output:\s*([\s\S]*?)(?=\n\s*(?:Input:|Constraints?:|Explanation|Example|$))/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) && tests.length < 6) {
    const input = m[1].trim();
    const expected = m[2].trim();
    if ((input && input !== "...") || (expected && expected !== "...")) tests.push({ input, expected });
  }
  return tests;
}

// Per-language starter templates (stdin → stdout). Python & JavaScript run in the
// browser; C++ & Java need the server judge (Judge0).
const STARTERS: Record<string, string> = {
  Python: "import sys\n\n# Read input from stdin, print your answer to stdout.\ndata = sys.stdin.read().split()\n\n# your solution here\nprint(len(data))",
  JavaScript: "// Read input with readline(); print with console.log().\nconst first = readline();\n\n// your solution here\nconsole.log(first);",
  "C++": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    // read from stdin, print to stdout\n    string s;\n    getline(cin, s);\n    cout << s << endl;\n    return 0;\n}",
  Java: "import java.util.*;\n\npublic class Main {\n    public static void main(String[] args) {\n        Scanner sc = new Scanner(System.in);\n        // read from stdin, print to stdout\n        if (sc.hasNextLine()) System.out.println(sc.nextLine());\n    }\n}",
};

const catalog: Problem[] = [
  { n: "Number of Islands", d: "med", plat: "lc" },
  { n: "Course Schedule", d: "med", plat: "lc" },
  { n: "Two Sum", d: "easy", plat: "lc" },
  { n: "Dijkstra Shortest Path", d: "hard", plat: "cf" },
  { n: "Merge Intervals", d: "med", plat: "cv" },
  { n: "Binary Search Basics", d: "easy", plat: "hr" },
];

const titles: Record<View, [string, string]> = {
  dash: ["Dashboard", "Your contests at a glance"],
  create: ["Create Contest", "Set up and invite friends"],
  join: ["Join Contest", "Enter a 6-digit code"],
  live: ["Live & Rivalry", "Compete in real time"],
  history: ["Contest History", "Your past contests"],
  compare: ["Compare Friend", "Head-to-head stats"],
  analysis: ["Post-contest", "Results, badges & graphs"],
  ai: ["AI Assistant", "Hints & approaches, not spoilers"],
};

const fmt = (s: number) => {
  const h = String(Math.floor(s / 3600)).padStart(2, "0");
  const m = String(Math.floor((s % 3600) / 60)).padStart(2, "0");
  const x = String(s % 60).padStart(2, "0");
  return `${h}:${m}:${x}`;
};

function looksLikeCode(t: string) {
  const codey = /(def\s|class\s|public\s|private\s|void\s|int\s|for\s*\(|while\s*\(|if\s*\(|=>|System\.out|cout\s*<<|printf|print\(|console\.log|return\s|#include|import\s|function\s)/;
  const braces = /[{};]/.test(t);
  const lines = t.split("\n");
  return (lines.length >= 3 && codey.test(t)) || (codey.test(t) && braces && t.length > 40) || /```/.test(t);
}

function parseProblemLink(url: string): Problem {
  let plat: PlatKey = "cv";
  if (/leetcode\.com/i.test(url)) plat = "lc";
  else if (/codeforces\.com/i.test(url)) plat = "cf";
  else if (/codechef\.com/i.test(url)) plat = "cc";
  else if (/hackerrank\.com/i.test(url)) plat = "hr";
  // Pull the real slug: prefer the segment after "problems"/"challenges",
  // else the last segment that isn't a page suffix like description/submissions.
  const JUNK = new Set(["description", "submissions", "solutions", "solution", "discussion", "editorial", "problem", "problems", "challenges"]);
  const segs = url.split("?")[0].split("#")[0].replace(/\/+$/, "").split("/").filter(Boolean);
  const pIdx = segs.findIndex((s) => /^(problems|challenges)$/i.test(s));
  let slug = pIdx >= 0 && segs[pIdx + 1] ? segs[pIdx + 1] : "";
  if (!slug) {
    for (let i = segs.length - 1; i >= 0; i--) { if (!JUNK.has(segs[i].toLowerCase())) { slug = segs[i]; break; } }
  }
  slug = (slug || "problem").replace(/[-_]/g, " ").trim();
  const name = slug.replace(/\b\w/g, (c) => c.toUpperCase());
  const d = (["easy", "med", "hard"] as const)[Math.floor(Math.random() * 3)];
  return { n: name || "Problem", d, plat, url };
}

export default function CodeContestPage() {
  const [view, setView] = useState<View>("dash");

  // create-contest state
  const [cName, setCName] = useState("");
  const [cPlat, setCPlat] = useState<PlatKey>("cv");
  const [cDur, setCDur] = useState("60");
  const [cUnit, setCUnit] = useState<"min" | "hr">("min");
  const [cDiff, setCDiff] = useState("all");
  const [probs, setProbs] = useState<Problem[]>([]); // host adds real problems (paste URL or pick a sample)
  const [probLink, setProbLink] = useState("");
  const [linkErr, setLinkErr] = useState<string | null>(null);
  const [friends, setFriends] = useState<{ id: string; init: string }[]>([]);
  const [inviteIn, setInviteIn] = useState("");
  const [copyTxt, setCopyTxt] = useState("Copy");

  // live room state
  const [curProb, setCurProb] = useState(0);
  const [solvedSet, setSolvedSet] = useState<Set<number>>(new Set());
  const [verdict, setVerdict] = useState<{ cls: string; text: string } | null>(null);
  const [testResults, setTestResults] = useState<CaseResult[] | null>(null);
  const [execBusy, setExecBusy] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [lang, setLang] = useState("Python");
  // Per-language code buffers — switching language loads that language's starter
  // (and keeps whatever you'd typed for it). Python & JavaScript run in-browser.
  const [codeByLang, setCodeByLang] = useState<Record<string, string>>(STARTERS);
  const editor = codeByLang[lang] ?? "";
  const setEditor = (v: string) => setCodeByLang((prev) => ({ ...prev, [lang]: v }));
  const [roomChat, setRoomChat] = useState<ChatMsg[]>([]);
  const [chatIn, setChatIn] = useState("");
  const [chatErr, setChatErr] = useState(false);
  const roomChatRef = useRef<HTMLDivElement>(null);

  // anti-cheat
  const [tabSwitches, setTabSwitches] = useState(0);
  const [focusPenalty, setFocusPenalty] = useState(0);

  // timer: counts down to the real contest end (start + duration)
  const [secs, setSecs] = useState(0);
  const [endsAt, setEndsAt] = useState<number | null>(null);

  // compare
  const [friendId, setFriendId] = useState("");
  const [cmpBusy, setCmpBusy] = useState(false);
  const [cmpErr, setCmpErr] = useState<string | null>(null);
  const [cmp, setCmp] = useState<null | {
    name: string; rows: [string, string | number, string | number, string][]; chart: [string, number, number][];
  }>(null);

  // AI assistant tab
  const [aiProb, setAiProb] = useState("");
  const [aiCode, setAiCode] = useState("");
  const [aiLevel, setAiLevel] = useState("beginner");
  const [aiChat, setAiChat] = useState<ChatMsg[]>([
    { who: "ai", label: "Assistant", text: "Type a problem (name or link), pick a hint level, then tap a button. I'll nudge you toward the idea without spoiling it — unless you ask for the full solution. 🙂" },
  ]);
  const [aiBusy, setAiBusy] = useState(false);
  const aiChatRef = useRef<HTMLDivElement>(null);

  const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  // Highlight @mentions (input is already HTML-safe, so this only styles them).
  const withMentions = (html: string) => html.replace(/@([a-zA-Z0-9_]+)/g, '<span style="color:var(--brand-d);font-weight:700">@$1</span>');

  // real contests from the CRUD API
  const [serverContests, setServerContests] = useState<ApiContest[]>([]);
  const [loadingContests, setLoadingContests] = useState(true);
  const [creating, setCreating] = useState(false);
  const [createErr, setCreateErr] = useState<string | null>(null);
  const [activeCode, setActiveCode] = useState<string | null>(null); // join code of the current contest
  const [activeContestId, setActiveContestId] = useState<string | null>(null);
  const [liveBoard, setLiveBoard] = useState<LeaderRow[] | null>(null);
  const [onlineIds, setOnlineIds] = useState<string[]>([]);
  const [rtStatus, setRtStatus] = useState<"connecting" | "connected" | "error">("connecting");
  const [rtError, setRtError] = useState<string>("");
  const [joinInput, setJoinInput] = useState("");
  const [joinBusy, setJoinBusy] = useState(false);
  const [joinErr, setJoinErr] = useState<string | null>(null);

  const refreshContests = useCallback(async () => {
    setLoadingContests(true);
    try {
      setServerContests(await listContests());
    } catch {
      // leave the list empty; the page still works with mock demo data
    } finally {
      setLoadingContests(false);
    }
  }, []);
  useEffect(() => { refreshContests(); }, [refreshContests]);

  const go = useCallback((v: View) => {
    if (view === "live" && v !== "live") {
      window.dispatchEvent(new Event("Overlay:ContestLeft"));
    }
    setView(v);
    window.scrollTo(0, 0);
  }, [view]);

  // timer tick
  useEffect(() => {
    if (!endsAt) return;
    const tick = () => setSecs(Math.max(0, Math.round((endsAt - Date.now()) / 1000)));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [endsAt]);

  // ── realtime room (Socket.IO): presence, chat, live leaderboard ──
  useEffect(() => {
    if (view !== "live" || !activeContestId) return;
    const cid = activeContestId;
    let cancelled = false;
    let s: ReturnType<typeof getSocket> | null = null;
    const onChat = (m: ChatEvent) =>
      setRoomChat((c) => [...c, { who: m.system ? "ai" : "them", label: m.system ? null : (m.user.displayName || m.user.handle), text: m.text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;") }]);
    const onBoard = (rows: LeaderRow[]) => setLiveBoard(rows);
    const onPresence = (ids: string[]) => setOnlineIds(ids);
    const onBlocked = () => setChatErr(true);
    // Server-authoritative anti-cheat feedback (score is already updated via onBoard).
    const onWarning = (p: { message?: string }) =>
      roomMsg("ai", "⚠️ Focus warning", p?.message || "Violation detected. Another one will cost points.");
    const onPenalty = (p: { penalty?: number; newScore?: number }) => {
      if (typeof p?.penalty === "number") setFocusPenalty((v) => v + p.penalty!);
      roomMsg("ai", "⛔ Penalty", `Anti-cheat penalty applied — −${p?.penalty ?? 0} points (score now ${p?.newScore ?? 0}). Keep solving inside Overlay.`);
    };
    const join = (sock: NonNullable<typeof s>) =>
      sock.emit("room:join", cid, (res: { leaderboard?: LeaderRow[]; online?: string[]; error?: string }) => {
        if (res?.leaderboard) setLiveBoard(res.leaderboard);
        if (res?.online) setOnlineIds(res.online);
      });
    (async () => {
      const [token, origin] = await Promise.all([fetchSocketToken(), resolveSocketOrigin()]);
      if (cancelled) return;
      s = getSocket(token, origin);
      s.on("chat:message", onChat);
      s.on("room:leaderboard", onBoard);
      s.on("room:presence", onPresence);
      s.on("chat:blocked", onBlocked);
      s.on("anticheat:warning", onWarning);
      s.on("anticheat:penalty", onPenalty);
      s.on("connect", () => { setRtStatus("connected"); setRtError(""); join(s!); }); // re-join on (re)connect
      s.on("connect_error", (e: Error) => { setRtStatus("error"); setRtError(e.message); });
      if (s.connected) { setRtStatus("connected"); join(s); }
    })();
    return () => {
      cancelled = true;
      if (s) {
        s.off("chat:message", onChat);
        s.off("room:leaderboard", onBoard);
        s.off("room:presence", onPresence);
        s.off("chat:blocked", onBlocked);
        s.off("anticheat:warning", onWarning);
        s.off("anticheat:penalty", onPenalty);
        s.off("connect");
        s.off("connect_error");
      }
    };
  }, [view, activeContestId]);

  // keep chats scrolled to the bottom
  useEffect(() => { const el = roomChatRef.current; if (el) el.scrollTop = el.scrollHeight; }, [roomChat]);
  useEffect(() => { const el = aiChatRef.current; if (el) el.scrollTop = el.scrollHeight; }, [aiChat]);

  const roomMsg = (who: ChatMsg["who"], label: string | null, text: string) => {
    setRoomChat((c) => [...c, { who, label, text }]);
  };

  // anti-cheat: leaving the contest tab reports to the server, which is the
  // authority on penalties. The local counter only drives the focus pill; the
  // actual score deduction + chat message come back via anticheat:penalty.
  useEffect(() => {
    const onHidden = () => {
      if (!document.hidden || view !== "live") return;
      setTabSwitches((n) => n + 1);
      if (activeContestId) {
        getSocket().emit("anticheat:focus_lost", { contestId: activeContestId, metadata: { at: Date.now() } });
      }
    };
    document.addEventListener("visibilitychange", onHidden);
    return () => document.removeEventListener("visibilitychange", onHidden);
  }, [view, activeContestId]);


  // ── create-contest actions ──
  const addProblem = () => {
    if (probs.length >= 6) return;
    const c = catalog[probs.length % catalog.length];
    const stmt = defaultStmt(c.n);
    setProbs((p) => [...p, { ...c, stmt, tests: parseTests(stmt) }]);
  };
  const rmProblem = (i: number) => {
    setProbs((p) => p.filter((_, idx) => idx !== i));
    setCurProb((cp) => (cp >= probs.length - 1 ? Math.max(0, probs.length - 2) : cp));
  };
  const addProblemFromLink = () => {
    const url = probLink.trim();
    if (!url || !/\.[a-z]{2,}/i.test(url)) { setLinkErr("Couldn't read that link — check the URL."); return; }
    if (probs.length >= 6) { setLinkErr("Max 6 problems."); return; }
    setLinkErr(null);
    const p = parseProblemLink(url); p.stmt = defaultStmt(p.n); p.tests = parseTests(p.stmt);
    setProbs((prev) => [...prev, p]); setProbLink("");
  };
  const addFriend = () => {
    const v = inviteIn.trim(); if (!v) return;
    setFriends((f) => [...f, { id: v, init: v.replace("@", "")[0]?.toUpperCase() || "?" }]); setInviteIn("");
  };
  const rmFriend = (i: number) => setFriends((f) => f.filter((_, idx) => idx !== i));

  // Enter the live room from a server contest (created or joined) — shared hydration.
  const enterFromApi = (c: ApiContest) => {
    setActiveCode(c.joinCode);
    setActiveContestId(c.id);
    if (c.id !== activeContestId) setRoomChat([]);
    setCName(c.name);
    setEndsAt((c.startedAt ? Date.parse(c.startedAt) : Date.now()) + c.durationMin * 60_000);
    if (c.problems?.length) {
      setProbs(c.problems.map((sp) => ({
        n: sp.title,
        d: (["easy", "med", "hard"].includes(sp.difficulty) ? sp.difficulty : "med") as Problem["d"],
        plat: (["cv", "lc", "cf", "cc", "hr"].includes(sp.platform) ? sp.platform : "cv") as PlatKey,
        url: sp.url || undefined,
        stmt: sp.statementHtml || defaultStmt(sp.title),
        tests: parseTests(sp.statementHtml || defaultStmt(sp.title)),
      })));
      setCurProb(0);
    }
    
    // Dispatch event to activate extension tracker
    window.dispatchEvent(new CustomEvent("Overlay:ContestJoined", {
      detail: {
        type: "contest",
        id: c.id,
        joinCode: c.joinCode,
        name: c.name,
        startedAt: c.startedAt,
        durationMin: c.durationMin,
      }
    }));
    
    go("live");
  };

  // Join a contest by 6-digit code, then enter its room.
  const doJoin = async () => {
    const code = joinInput.trim();
    if (!/^\d{6}$/.test(code)) { setJoinErr("Enter the 6-digit code."); return; }
    setJoinBusy(true); setJoinErr(null);
    try {
      enterFromApi(await joinContest(code));
      await refreshContests();
    } catch (e) {
      setJoinErr(e instanceof Error ? e.message : "Couldn't join that contest.");
    } finally {
      setJoinBusy(false);
    }
  };

  // Persist the contest via the API, then enter the room with the stored problems.
  const startContest = async () => {
    if (probs.length < 4) { setCreateErr("Add at least 4 problems to start."); return; }
    setCreating(true); setCreateErr(null);
    try {
      const created = await createContest({
        name: cName.trim() || "Untitled contest",
        platform: cPlat,
        durationMin: cUnit === "hr" ? Number(cDur) * 60 : Number(cDur),
        difficulty: cDiff,
        invites: friends.map((f) => f.id),
        problems: probs.map((p) => (p.url ? { url: p.url } : { title: p.n, platform: p.plat, difficulty: p.d })),
      });
      enterFromApi(created);
      await refreshContests();
    } catch (e) {
      setCreateErr(e instanceof Error ? e.message : "Couldn't create the contest.");
    } finally {
      setCreating(false);
    }
  };

  const removeContest = async (id: string) => {
    setServerContests((cs) => cs.filter((c) => c.id !== id)); // optimistic
    try { await deleteContest(id); } catch { refreshContests(); }
  };
  const copyLink = () => {
    navigator.clipboard?.writeText(activeCode || "").catch(() => {});
    setCopyTxt("Copied!"); setTimeout(() => setCopyTxt("Copy"), 1500);
  };

  // ── live room actions ── (real in-browser execution)
  const runCode = async (submit: boolean) => {
    const p = probs[curProb];
    if (!p) return;
    setExecBusy(true);
    setTestResults(null);
    setVerdict({ cls: "pill wait", text: submit ? "Judging…" : "Running…" });
    // Run = first sample case; Submit = all sample cases.
    const tests = submit ? (p.tests || []) : (p.tests?.slice(0, 1) || []);
    const r = await execCode(lang, editor, tests);
    setExecBusy(false);
    if (r.error) { setVerdict({ cls: "pill wait", text: r.error }); return; }
    setTestResults(r.cases);
    const total = r.cases.length;
    const passed = r.cases.filter((c) => c.pass).length;
    const allPass = total > 0 && passed === total;
    if (submit) {
      if (allPass) {
        setVerdict({ cls: "pill ok", text: `✓ Accepted · ${passed}/${total}` });
        const firstSolve = !solvedSet.has(curProb);
        setSolvedSet((s) => new Set(s).add(curProb));
        roomMsg("ai", "Verdict", `Accepted ✅ — ${passed}/${total} tests passed. +100 points.`);
        if (firstSolve && activeContestId) getSocket().emit("score:solved", { contestId: activeContestId, points: 100 });
      } else {
        setVerdict({ cls: "pill wait", text: `✗ ${passed}/${total} passed` });
      }
    } else {
      setVerdict({ cls: total === 0 || allPass ? "pill ok" : "pill wait", text: total === 0 ? "Ran — see output below" : `${passed}/${total} sample passed` });
    }
  };
  const roomHint = async () => {
    const p = probs[curProb];
    if (!p) return;
    roomMsg("me", null, `💡 Hint for Q${curProb + 1} · ${p.n}`);
    setAiBusy(true);
    try {
      const text = await aiHint({ title: p.n, difficulty: p.d, statementHtml: p.stmt || null }, "beginner", editor);
      roomMsg("ai", "AI · hint", escapeHtml(text));
    } catch {
      roomMsg("ai", "AI · hint", "Hint unavailable right now — is the model server running?");
    } finally {
      setAiBusy(false);
    }
  };
  const sendChat = async () => {
    const v = chatIn.trim(); if (!v) return;
    // Instant local guard for obvious code…
    if (looksLikeCode(v)) {
      setChatErr(true);
      roomMsg("ai", "🛡️ AI integrity", "I blocked a message that looked like a full solution. During a live contest you can share hints and discuss ideas — full code unlocks after the round.");
      setChatIn(""); return;
    }
    setChatErr(false);
    // Realtime path: server classifies + broadcasts to others; we render our own.
    if (activeContestId) {
      getSocket().emit("chat:send", { contestId: activeContestId, text: v });
      setRoomChat((c) => [...c, { who: "me", label: "You", text: escapeHtml(v) }]);
      setChatIn("");
      return;
    }
    // Offline fallback (no live contest): local classify + echo.
    try {
      const r = await aiClassify(v);
      if (r.blocked) {
        setChatErr(true);
        roomMsg("ai", "🛡️ AI integrity", r.reason || "That looked like a full solution — blocked during a live contest.");
        setChatIn(""); return;
      }
    } catch {
      // classifier unavailable → don't block chat
    }
    setRoomChat((c) => [...c, { who: "me", label: "You", text: escapeHtml(v) }]); setChatIn("");
  };

  // ── compare ──
  // Both sides come from real Overlay public profiles (the same data as /u/<handle>).
  const loadFriend = async () => {
    const handle = friendId.trim().replace(/^@/, "").replace(/^.*\//, "");
    if (!handle) { setCmpErr("Enter your friend's Overlay handle."); return; }
    setCmpBusy(true); setCmpErr(null);
    try {
      const meRes = await apiFetch(`${API_URL}/auth/me`, { credentials: "include" });
      const myHandle = ((await meRes.json().catch(() => ({}))) as { user?: { handle?: string } }).user?.handle;
      const get = async (h: string) => {
        const r = await fetch(`${API_URL}/public/${encodeURIComponent(h)}`, { credentials: "include" });
        if (!r.ok) throw new Error(r.status === 404 ? `No Overlay profile called @${h}.` : "Couldn't load that profile.");
        return r.json() as Promise<PublicStats>;
      };
      const [me, fr] = await Promise.all([myHandle ? get(myHandle) : Promise.resolve({ user: { handle: "you", displayName: "You" } } as PublicStats), get(handle)]);
      const plat = (p: PublicStats) => p.stats?.platforms || {};
      const lc = (p: PublicStats) => plat(p).leetcode || {};
      const best = (p: PublicStats) => Math.max(0, ...Object.values(plat(p)).map((x) => x.rating || 0)) || "—";
      const acc = (p: PublicStats) => { const a = Object.values(plat(p)).map((x) => x.accuracy).filter((x): x is number => typeof x === "number"); return a.length ? Math.round(a.reduce((s, x) => s + x, 0) / a.length) + "%" : "—"; };
      const names: [string, string][] = [["leetcode", "LeetCode"], ["codeforces", "Codeforces"], ["codechef", "CodeChef"], ["hackerrank", "HackerRank"]];
      setCmp({
        name: fr.user.displayName || fr.user.handle,
        rows: [
          ["Problems solved", me.stats?.totalSolved ?? 0, fr.stats?.totalSolved ?? 0, "num"],
          ["LeetCode E/M/H", `${lc(me).easy ?? 0}/${lc(me).medium ?? 0}/${lc(me).hard ?? 0}`, `${lc(fr).easy ?? 0}/${lc(fr).medium ?? 0}/${lc(fr).hard ?? 0}`, "txt"],
          ["Best rating", best(me), best(fr), "num"],
          ["Contests played", me.stats?.totalContests ?? 0, fr.stats?.totalContests ?? 0, "num"],
          ["Accuracy", acc(me), acc(fr), "pct"],
        ],
        chart: names.map(([k, n]) => [n, plat(me)[k]?.total ?? 0, plat(fr)[k]?.total ?? 0] as [string, number, number]).filter(([, a, b]) => a || b),
      });
    } catch (e) {
      setCmp(null); setCmpErr((e as Error).message);
    } finally { setCmpBusy(false); }
  };

  // ── AI assistant tab ──
  const aiAsk = async (kind: string) => {
    const prob = aiProb.trim();
    if (!prob) { setAiChat((c) => [...c, { who: "ai", label: "Assistant", text: "Type the problem name or link first." }]); return; }
    if (kind === "mistake" && !aiCode.trim()) { setAiChat((c) => [...c, { who: "ai", label: "Assistant", text: "Paste your code in the box first, then tap Analyze my mistake." }]); return; }
    const qlabel = ({ explain: "Explain", hint: "Hint", approach: "Approach", mistake: "Analyze mistake", solution: "Full solution" } as Record<string, string>)[kind];
    const ask = ({
      explain: "Explain what this problem is asking, with a small example input and output. Do not give the solution.",
      hint: "Give me one hint that nudges me toward the key idea. Do not give the approach or any code.",
      approach: "Suggest the approach step by step with its time and space complexity, but no code.",
      mistake: "Here is my code. Find what is wrong (bugs, edge cases, complexity) and tell me how to fix it, without rewriting the whole solution:",
      solution: "Give the full solution: the idea, its complexity, and clean code.",
    } as Record<string, string>)[kind];
    const level = `I am at the ${aiLevel} level, so pitch the explanation for that.`;
    const question = `Coding problem: ${prob}\n${level}\n${ask}${kind === "mistake" ? `\n\n\`\`\`\n${aiCode.slice(0, 1500)}\n\`\`\`` : ""}`;
    setAiChat((c) => [...c, { who: "me", label: null, text: `${qlabel} · <b>${escapeHtml(prob)}</b> · <i>${aiLevel}</i>` }]);
    setAiBusy(true);
    try {
      const text = await aiTutor(question);
      setAiChat((c) => [...c, { who: "ai", label: `${aiLevel} · ${qlabel}`, text, md: true }]);
    } catch (e) {
      setAiChat((c) => [...c, { who: "ai", label: "AI", text: escapeHtml((e as Error).message || "The AI is busy right now. Try again in a minute.") }]);
    } finally {
      setAiBusy(false);
    }
  };

  const cur = probs[curProb];
  const timerLow = secs < 300;
  const integrity =
    tabSwitches === 0 ? { cls: "pill ok", text: "🛡️ Focus OK" } :
    tabSwitches < 2 ? { cls: "pill wait", text: `⚠️ ${tabSwitches} tab switch` } :
    { cls: "pill live", text: `⚠️ ${tabSwitches} switches · −${focusPenalty}`, dot: true };

  const statusPill = (s: string) =>
    s === "live" ? <span className="pill live"><span className="dot"></span> Live</span> :
    s === "ended" ? <span className="pill" style={{ background: "var(--paper)", color: "var(--muted)" }}>Ended</span> :
    <span className="pill wait">Draft</span>;
  const fmtDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "2-digit" });
  const platKey = (p: string): PlatKey => (["cv", "lc", "cf", "cc", "hr"].includes(p) ? (p as PlatKey) : "cv");

  return (
    <div className={styles.cc}>
      {/* icon sprite (cc- prefixed to avoid clashing with the layout's symbols) */}
      <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true" focusable="false">
        <symbol id="cc-plus" viewBox="0 0 24 24"><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></symbol>
        <symbol id="cc-swords" viewBox="0 0 24 24"><path d="M14.5 17.5 3 6V3h3l11.5 11.5" /><path d="m13 19 6-6" /><path d="m16 16 4 4" /><path d="M19.5 17.5 21 19l-2 2-1.5-1.5" /><path d="M9.5 6.5 21 18V21h-3L6.5 9.5" /></symbol>
        <symbol id="cc-users" viewBox="0 0 24 24"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" /></symbol>
        <symbol id="cc-bot" viewBox="0 0 24 24"><rect x="3" y="8" width="18" height="12" rx="3" /><path d="M12 8V4M8 4h8" /><circle cx="8.5" cy="14" r="1" /><circle cx="15.5" cy="14" r="1" /></symbol>
        <symbol id="cc-clock" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" /><polyline points="12 7 12 12 15 14" /></symbol>
        <symbol id="cc-trophy" viewBox="0 0 24 24"><path d="M6 9a6 6 0 0 0 12 0V4H6z" /><path d="M6 5H3v2a3 3 0 0 0 3 3M18 5h3v2a3 3 0 0 1-3 3M9 21h6M12 15v6" /></symbol>
        <symbol id="cc-flame" viewBox="0 0 24 24"><path d="M12 3c0 3-4 4-4 8a4 4 0 0 0 8 0c0-1.5-1-2.8-1-2.8S16 12 16 14" /><path d="M12 21a6 6 0 0 0 6-6c0-5-6-12-6-12" /></symbol>
        <symbol id="cc-bolt" viewBox="0 0 24 24"><polygon points="13 2 4 14 11 14 10 22 20 9 13 9 13 2" /></symbol>
        <symbol id="cc-history" viewBox="0 0 24 24"><path d="M3 3v5h5" /><path d="M3.05 13A9 9 0 1 0 6 5.3L3 8" /><polyline points="12 7 12 12 15 14" /></symbol>
        <symbol id="cc-copy" viewBox="0 0 24 24"><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h10" /></symbol>
        <symbol id="cc-x" viewBox="0 0 24 24"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></symbol>
        <symbol id="cc-check" viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12" /></symbol>
      </svg>

      {/* section tabs */}
      <div className="ctabs">
        {(Object.keys(titles) as View[]).map((v) => (
          <a key={v} href="#" className={view === v ? "active" : ""} onClick={(e) => { e.preventDefault(); go(v); }}>
            {{ dash: "Dashboard", create: "Create", join: "Join", live: "Live & Rivalry", history: "History", compare: "Compare Friend", analysis: "Post-contest", ai: "AI Assistant" }[v]}
          </a>
        ))}
      </div>

      {/* ── DASHBOARD ── */}
      <section className={`view${view === "dash" ? " on" : ""}`}>
        <div className="stats">
          <div className="stat"><div className="l"><svg className="ico sm"><use href="#cc-trophy" /></svg> Contests created</div><div className="n">{serverContests.length}</div><div className="d">by you</div></div>
          <div className="stat"><div className="l"><svg className="ico sm g"><use href="#cc-check" /></svg> Live now</div><div className="n">{serverContests.filter((c) => c.status === "live").length}</div><div className="d">in progress</div></div>
          <div className="stat"><div className="l"><svg className="ico sm a"><use href="#cc-bolt" /></svg> Problems solved</div><div className="n">{solvedSet.size}</div><div className="d">this session</div></div>
          <div className="stat"><div className="l"><svg className="ico sm r"><use href="#cc-flame" /></svg> Total problems</div><div className="n">{serverContests.reduce((s, c) => s + (c.problemCount ?? 0), 0)}</div><div className="d">across contests</div></div>
        </div>

        <div className="grid g-2">
          <div className="card">
            <h3><svg className="ico sm"><use href="#cc-swords" /></svg> {activeContestId ? "Active contest" : "Start a contest"} {activeContestId && <span className="pill live"><span className="dot"></span> LIVE</span>}</h3>
            {activeContestId ? (
              <>
                <div className="desc">{serverContests.find((c) => c.id === activeContestId)?.name || "In progress"} · {probs.length} problems</div>
                <div className="row" style={{ justifyContent: "space-between" }}>
                  <div><div className={`timer${timerLow ? " low" : ""}`}>{fmt(secs)}</div><div className="sub">time remaining</div></div>
                  <div style={{ textAlign: "right" }}>
                    <div style={{ fontSize: 22, fontWeight: 800 }}>{solvedSet.size}<span style={{ color: "var(--faint)", fontSize: 15 }}>/{probs.length} solved</span></div>
                  </div>
                </div>
                <button className="btn brand" style={{ marginTop: 16, width: "100%" }} onClick={() => go("live")}>Enter contest room →</button>
              </>
            ) : (
              <>
                <div className="desc">No live contest yet. Create one or join a friend&apos;s with a 6-digit code.</div>
                <div className="row" style={{ gap: 8, marginTop: 12 }}>
                  <button className="btn brand" style={{ flex: 1 }} onClick={() => go("create")}>Create</button>
                  <button className="btn" style={{ flex: 1 }} onClick={() => go("join")}>Join</button>
                </div>
              </>
            )}
          </div>

          <div className="card">
            <h3><svg className="ico sm"><use href="#cc-trophy" /></svg> Live leaderboard {liveBoard && <span className="pill live"><span className="dot"></span> LIVE</span>}</h3>
            {liveBoard && liveBoard.length > 0 ? (
              <div className="tbl-wrap"><table><tbody>
                {liveBoard.slice(0, 8).map((p, i) => (
                  <tr key={p.id}>
                    <td style={{ width: 34 }}><span className={`rank ${i < 3 ? ["g1", "g2", "g3"][i] : ""}`}>{i + 1}</span></td>
                    <td><span className="who"><span className="av" style={{ background: AVCOL[i % 4] }}>{(p.displayName || p.handle).slice(0, 1).toUpperCase()}</span>{p.displayName || p.handle}</span></td>
                    <td className="mono" style={{ textAlign: "right", color: "var(--brand-d)", fontWeight: 700 }}>{p.score}</td>
                  </tr>
                ))}
              </tbody></table></div>
            ) : (
              <div className="empty">Join or start a live contest to see the real-time leaderboard.</div>
            )}
          </div>
        </div>

        <div className="card">
          <h3><svg className="ico sm"><use href="#cc-history" /></svg> Your contests</h3>
          <div className="tbl-wrap"><table>
            <thead><tr><th>Contest</th><th>Platform</th><th>Problems</th><th>Created</th><th>Status</th></tr></thead>
            <tbody>
              {loadingContests ? (
                <tr><td colSpan={5} className="sub" style={{ padding: 16 }}>Loading your contests…</td></tr>
              ) : serverContests.length === 0 ? (
                <tr><td colSpan={5}><div className="empty">No contests yet — create one to get started.</div></td></tr>
              ) : serverContests.slice(0, 5).map((c) => (
                <tr key={c.id}>
                  <td style={{ fontWeight: 600 }}>{c.name}</td>
                  <td><span className="who"><PlatIcon k={platKey(c.platform)} />{platName[platKey(c.platform)]}</span></td>
                  <td className="mono">{c.problemCount ?? c.problems?.length ?? 0}</td>
                  <td className="mono" style={{ color: "var(--faint)" }}>{fmtDate(c.createdAt)}</td>
                  <td>{statusPill(c.status)}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        </div>
      </section>

      {/* ── CREATE ── */}
      <section className={`view${view === "create" ? " on" : ""}`}>
        <div className="grid g-2">
          <div className="card">
            <h3><svg className="ico sm"><use href="#cc-plus" /></svg> Create a contest</h3>
            <div className="desc">Set up a friendly contest and invite your friends.</div>

            <div className="field"><label className="fl">Contest name</label><input className="in" value={cName} placeholder="e.g. Saturday DSA sprint" maxLength={80} onChange={(e) => setCName(e.target.value)} /></div>

            <div className="two">
              <div className="field"><label className="fl">Platform</label>
                <select value={cPlat} onChange={(e) => setCPlat(e.target.value as PlatKey)}>
                  <option value="cv">Overlay (mixed)</option>
                  <option value="lc">LeetCode</option>
                  <option value="cf">Codeforces</option>
                  <option value="cc">CodeChef</option>
                  <option value="hr">HackerRank</option>
                </select>
              </div>
              <div className="field"><label className="fl">Duration</label>
                <div className="row" style={{ gap: 8 }}>
                  <input className="in" type="number" value={cDur} min={5} style={{ flex: 1 }} onChange={(e) => setCDur(e.target.value)} />
                  <select style={{ width: 110 }} value={cUnit} onChange={(e) => setCUnit(e.target.value as "min" | "hr")}><option value="min">minutes</option><option value="hr">hours</option></select>
                </div>
              </div>
            </div>

            <div className="field"><label className="fl">Difficulty filter</label>
              <div className="seg">
                {[["all", "All"], ["easy", "Easy"], ["med", "Medium"], ["hard", "Hard"]].map(([d, lbl]) => (
                  <button key={d} className={cDiff === d ? "on" : ""} onClick={() => setCDiff(d)}>{lbl}</button>
                ))}
              </div>
            </div>

            <div className="field">
              <label className="fl">Problems <span className="sub">(paste 4–6 problem links)</span></label>
              <div className="row" style={{ gap: 8, marginBottom: 10 }}>
                <input className="in" value={probLink} placeholder="Paste a problem URL — e.g. leetcode.com/problems/two-sum" style={{ flex: 1, minWidth: 0 }}
                  onChange={(e) => setProbLink(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") { addProblemFromLink(); e.preventDefault(); } }} />
                <button className="btn brand sm" onClick={addProblemFromLink}><svg className="ico sm"><use href="#cc-plus" /></svg> Add</button>
              </div>
              {linkErr && <div className="sub" style={{ color: "var(--rose-d)", margin: "-4px 0 8px" }}>{linkErr}</div>}
              <div>
                {probs.length === 0 ? (
                  <div className="empty" style={{ padding: 14 }}>No problems yet — add 4 to 6.</div>
                ) : probs.map((p, i) => (
                  <div className="pk" key={i}>
                    <PlatIcon k={p.plat} />
                    <span className="nm">{p.n}</span>
                    <span className={`diff ${p.d}`}>{p.d.toUpperCase()}</span>
                    <button className="btn ghost sm" onClick={() => rmProblem(i)}><svg className="ico sm"><use href="#cc-x" /></svg></button>
                  </div>
                ))}
              </div>
              <button className="btn ghost sm" disabled={probs.length >= 6} onClick={addProblem}>or pick a sample problem</button>
            </div>

            <div className="field"><label className="fl">Invite friends</label>
              <div className="chipin">
                {friends.map((f, i) => (
                  <span className="fchip" key={i}>
                    <span className="av" style={{ width: 22, height: 22, fontSize: 10, background: AVCOL[i % 4] }}>{f.init}</span>{f.id}
                    <span className="x" onClick={() => rmFriend(i)}><svg className="ico sm"><use href="#cc-x" /></svg></span>
                  </span>
                ))}
                <input className="in" value={inviteIn} placeholder="Friend's Overlay / platform ID + Enter" style={{ flex: 1, minWidth: 180 }}
                  onChange={(e) => setInviteIn(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") { addFriend(); e.preventDefault(); } }} />
              </div>
            </div>

            <button className="btn brand" style={{ width: "100%", marginTop: 6 }} onClick={startContest} disabled={creating}><svg className="ico sm"><use href="#cc-swords" /></svg> {creating ? "Creating…" : "Open lobby & start"}</button>
            {createErr && <div className="sub" style={{ color: "var(--rose-d)", marginTop: 8 }}>{createErr}</div>}
          </div>

          <div className="card">
            <h3><svg className="ico sm"><use href="#cc-users" /></svg> Contest lobby</h3>
            <div className="desc">Preview before you start.</div>
            <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
              <span className="pill" style={{ background: "var(--brand-soft)", color: "var(--brand-d)" }}><PlatIcon k={cPlat} size={16} /> {platName[cPlat]}</span>
              <span className="pill wait"><svg className="ico sm"><use href="#cc-clock" /></svg> {cDur} {cUnit}</span>
              <span className="pill ok">{probs.length} problems</span>
            </div>
            <div style={{ margin: "14px 0 8px", fontSize: 12, fontWeight: 700, color: "var(--faint)", textTransform: "uppercase", letterSpacing: ".04em" }}>Participants</div>
            <div>
              {[{ id: "You (host)", init: "Y", host: true }, ...friends.map((f) => ({ ...f, host: false }))].map((f, i) => (
                <div className="pk" key={i}>
                  <span className="av" style={{ background: AVCOL[i % 4] }}>{f.init}</span>
                  <span className="nm">{f.id}</span>
                  <span className={f.host ? "pill ok" : "pill wait"}>{f.host ? "Host" : "Invited"}</span>
                </div>
              ))}
            </div>
            <div className="sub" style={{ marginTop: 6, color: "var(--faint)" }}>Invited friends join with the 6-digit code below — they appear live on the room leaderboard once they join.</div>

            <div style={{ marginTop: 16, padding: 12, border: "1px dashed var(--border-2)", borderRadius: 11 }}>
              <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
                <div>
                  <div style={{ fontSize: 12, fontWeight: 700, color: "var(--faint)" }}>Join code — share this 6-digit number</div>
                  <div className="mono" style={{ fontSize: 22, fontWeight: 800, letterSpacing: ".28em", color: "var(--brand-d)", marginTop: 4 }}>
                    {activeCode || "— — — — — —"}
                  </div>
                </div>
                <button className="btn sm" onClick={copyLink} disabled={!activeCode}><svg className="ico sm"><use href="#cc-copy" /></svg> <span>{copyTxt}</span></button>
              </div>
              {!activeCode && <div className="sub" style={{ marginTop: 8 }}>Create the contest to generate its code — friends join from the <b>Join</b> tab.</div>}
            </div>
          </div>
        </div>
      </section>

      {/* ── JOIN ── */}
      <section className={`view${view === "join" ? " on" : ""}`}>
        <div className="card" style={{ maxWidth: 460, margin: "0 auto" }}>
          <h3><svg className="ico sm"><use href="#cc-users" /></svg> Join a contest</h3>
          <div className="desc">Ask the host for the 6-digit code, enter it, and jump into the room.</div>
          <input
            className="in mono"
            style={{ fontSize: 26, letterSpacing: ".3em", textAlign: "center", fontWeight: 800, marginTop: 8 }}
            inputMode="numeric" maxLength={6} placeholder="000000"
            value={joinInput}
            onChange={(e) => setJoinInput(e.target.value.replace(/\D/g, "").slice(0, 6))}
            onKeyDown={(e) => { if (e.key === "Enter") doJoin(); }}
          />
          <button className="btn brand" style={{ width: "100%", marginTop: 12 }} onClick={doJoin} disabled={joinBusy}>
            {joinBusy ? "Joining…" : "Join contest →"}
          </button>
          {joinErr && <div className="sub" style={{ color: "var(--rose-d)", marginTop: 8 }}>{joinErr}</div>}
        </div>
      </section>

      {/* ── LIVE ROOM ── */}
      <section className={`view${view === "live" ? " on" : ""}`}>
        {!activeContestId ? (
          <div className="card" style={{ maxWidth: 520, margin: "0 auto", textAlign: "center" }}>
            <h3 style={{ justifyContent: "center" }}><svg className="ico sm"><use href="#cc-swords" /></svg> No live contest</h3>
            <div className="desc">You&apos;re not in a contest right now. Create one and invite friends, or join a friend&apos;s with their 6-digit code.</div>
            <div className="row" style={{ gap: 8, marginTop: 12, justifyContent: "center" }}>
              <button className="btn brand" onClick={() => go("create")}>Create a contest</button>
              <button className="btn" onClick={() => go("join")}>Join with a code</button>
            </div>
          </div>
        ) : (<>
        <div className="card room-top">
          <div>
            <h3 style={{ margin: 0 }}><svg className="ico sm"><use href="#cc-clock" /></svg> {cName} <span className="pill live"><span className="dot"></span> LIVE</span></h3>
            <div className="sub">🔒 Everything stays in Overlay during the contest — no leaving to the source site</div>
          </div>
          <div className="row" style={{ gap: 10, flexWrap: "wrap" }}>
            <span className={integrity.cls} title="Focus integrity — tab switches are detected">{"dot" in integrity && integrity.dot ? <span className="dot"></span> : null}{integrity.text}</span>
            <div style={{ textAlign: "right" }}><div className={`timer${timerLow ? " low" : ""}`} style={{ fontSize: 26 }}>{fmt(secs)}</div><div className="sub">{secs > 0 ? "time left" : "time's up"}</div></div>
          </div>
        </div>

        <div className="ptabs">
          {probs.length === 0 ? (
            <span className="sub">Add problems in “Create” — they show up here to solve.</span>
          ) : probs.map((p, i) => (
            <button key={i} className={i === curProb ? "on" : ""} onClick={() => setCurProb(i)}>
              <PlatIcon k={p.plat} size={16} />Q{i + 1}{solvedSet.has(i) ? <span className="tick"> ✓</span> : null}
            </button>
          ))}
        </div>

        <div className="room">
          <div className="card">
            <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
              <h3 style={{ margin: 0 }}><PlatIcon k={cur ? cur.plat : "lc"} /> {cur ? cur.n : "—"} {cur && <span className={`diff ${cur.d}`}>{cur.d.toUpperCase()}</span>}</h3>
              <span className="pill" style={{ background: "var(--paper)", color: "var(--muted)" }} title={cur?.url ? `Source: ${cur.url} — opens only after the contest` : "In-app only"}>🔒 {view === "live" ? "Source locked" : "In-app only"}</span>
            </div>
            {/* Source-lock: during a LIVE round the statement can't be selected, copied,
                right-clicked or dragged out — it renders in-app only. The code editor
                below stays fully usable. Unlocks post-contest for review. */}
            <div
              className="stmt"
              onCopy={(e) => { if (view === "live") e.preventDefault(); }}
              onCut={(e) => { if (view === "live") e.preventDefault(); }}
              onContextMenu={(e) => { if (view === "live") e.preventDefault(); }}
              onDragStart={(e) => { if (view === "live") e.preventDefault(); }}
              style={view === "live" ? { userSelect: "none", WebkitUserSelect: "none" } : undefined}
              dangerouslySetInnerHTML={{ __html: cur ? (cur.stmt || defaultStmt(cur.n)) : "" }}
            />

            <div className="row" style={{ justifyContent: "space-between", margin: "14px 0 8px" }}>
              <label className="fl" style={{ margin: 0 }}>Your solution — write it in Overlay</label>
              <select style={{ width: 150 }} value={lang} onChange={(e) => setLang(e.target.value)}><option>Python</option><option>C++</option><option>Java</option><option>JavaScript</option></select>
            </div>
            <textarea className="editor" spellCheck={false} style={{ minHeight: 300, fontSize: 14, lineHeight: 1.55 }} value={editor} onChange={(e) => setEditor(e.target.value)}
              onPaste={(e) => {
                // Report large pastes to the server anti-cheat (it decides on a penalty).
                const text = e.clipboardData.getData("text");
                if (activeContestId && view === "live" && text.length >= 40) {
                  getSocket().emit("anticheat:paste", { contestId: activeContestId, metadata: { textLength: text.length } });
                }
              }} />
            <div className="sub" style={{ marginTop: 6, color: "var(--faint)" }}>
              Reads from <b>stdin</b>, prints to <b>stdout</b>. Python &amp; JavaScript run in your browser; C++, Java &amp; more run on the server judge.
            </div>
            <div className="row" style={{ gap: 8, marginTop: 10, flexWrap: "wrap" }}>
              <button className="btn sm" onClick={() => runCode(false)} disabled={execBusy}>{execBusy ? "Running…" : "▶ Run"}</button>
              <button className="btn brand sm" onClick={() => runCode(true)} disabled={execBusy}>Submit</button>
              <button className="btn sm" style={{ borderColor: "var(--brand-soft)", color: "var(--brand-d)" }} onClick={roomHint} disabled={aiBusy}>{aiBusy ? "Thinking…" : "💡 AI hint"}</button>
              {verdict && <span className={verdict.cls}>{verdict.text}</span>}
            </div>

            {testResults && (
              <div style={{ marginTop: 12 }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: "var(--faint)", marginBottom: 6, textTransform: "uppercase", letterSpacing: ".04em" }}>Test cases</div>
                {testResults.map((c, i) => (
                  <div key={i} style={{ border: "1px solid var(--border-2)", borderRadius: 9, padding: "8px 10px", marginBottom: 6 }}>
                    <div style={{ fontWeight: 700, color: c.pass ? "#16a34a" : "var(--rose-d)" }}>
                      {c.pass ? "✓ Passed" : "✗ Failed"} · case {i + 1}
                    </div>
                    {c.error ? (
                      <pre style={{ whiteSpace: "pre-wrap", margin: "6px 0 0", fontSize: 12, color: "var(--rose-d)" }}>{c.error}</pre>
                    ) : (
                      <div style={{ fontSize: 12, marginTop: 4, display: "grid", gap: 2 }}>
                        {c.input !== "" && <div><b>Input:</b> <span className="mono">{c.input}</span></div>}
                        {c.expected != null && <div><b>Expected:</b> <span className="mono">{c.expected}</span></div>}
                        <div><b>Got:</b> <span className="mono">{c.got || "(no output)"}</span></div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 16, minWidth: 0 }}>
            <div className="card" style={{ display: "flex", flexDirection: "column" }}>
              <h3 style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <svg className="ico sm"><use href="#cc-users" /></svg> Live chat
                <span className="pill" style={{ fontSize: 11, background: rtStatus === "connected" ? "var(--green-soft, #e7f7ee)" : rtStatus === "error" ? "var(--rose-soft)" : "var(--paper)", color: rtStatus === "connected" ? "var(--green)" : rtStatus === "error" ? "var(--rose-d)" : "var(--faint)" }} title={rtError}>
                  <span className="dot" style={{ background: rtStatus === "connected" ? "var(--green)" : rtStatus === "error" ? "var(--rose-d)" : "var(--faint)" }} /> {rtStatus === "connected" ? "Live" : rtStatus === "error" ? "Offline" : "Connecting…"}
                </span>
              </h3>
              {rtStatus === "error" && <div className="sub" style={{ color: "var(--rose-d)", marginBottom: 6 }}>Realtime not connected: {rtError || "check NEXT_PUBLIC_SOCKET_URL"}. Presence & live chat need it.</div>}
              <div className="chat room-chat" ref={roomChatRef}>
                {roomChat.length === 0 && <div className="sub" style={{ padding: 8 }}>No messages yet. Say hi — hints are fine, full code is blocked during the round.</div>}
                {roomChat.map((m, i) => (
                  <div className={`msg ${m.who === "me" ? "me" : "ai"}`} key={i}>
                    {m.label && <div className="lvl">{m.label}</div>}
                    <span dangerouslySetInnerHTML={{ __html: withMentions(m.text) }} />
                  </div>
                ))}
              </div>
              {chatErr && <div className="sub" style={{ color: "var(--rose-d)", marginTop: 8 }}>🛡️ Blocked — that looks like full code. Sharing solutions is disabled during a live contest.</div>}
              {emojiOpen && (
                <div className="row" style={{ gap: 4, marginTop: 8, flexWrap: "wrap" }}>
                  {["😀", "😂", "🔥", "👍", "🎉", "😅", "🤔", "💡", "🚀", "🙌", "❤️", "😎", "🥳", "😭", "🤝", "✅"].map((em) => (
                    <button key={em} className="btn sm" style={{ padding: "3px 7px" }} onClick={() => { setChatIn((v) => v + em); }}>{em}</button>
                  ))}
                </div>
              )}
              <div className="row" style={{ gap: 8, marginTop: 10 }}>
                <button className="btn sm" onClick={() => setEmojiOpen((o) => !o)} title="Emojis">😊</button>
                <button className="btn sm" onClick={() => setChatIn((v) => (v + " @").replace(/^\s+/, ""))} title="Mention a friend">@</button>
                <input className="in" value={chatIn} placeholder="Message your friends… @mention · emoji · hints ok, full code blocked" style={{ flex: 1, minWidth: 0 }}
                  onChange={(e) => setChatIn(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") { sendChat(); e.preventDefault(); } }} />
                <button className="btn brand sm" onClick={sendChat}>Send</button>
              </div>
            </div>
            <div className="card">
              <h3><svg className="ico sm"><use href="#cc-trophy" /></svg> Leaderboard {liveBoard && <span className="pill live" style={{ marginLeft: 6 }}><span className="dot"></span> LIVE</span>}</h3>
              <div>
                {liveBoard ? (
                  liveBoard.length === 0 ? (
                    <div className="sub">No participants yet.</div>
                  ) : liveBoard.map((pp, i) => {
                    const name = pp.displayName || pp.handle;
                    return (
                      <div className="pk" style={{ border: "none", padding: "7px 0", margin: 0 }} key={pp.id}>
                        <span className={`rank ${i < 3 ? ["g1", "g2", "g3"][i] : ""}`}>{i + 1}</span>
                        <span className="av" style={{ background: AVCOL[i % 4], position: "relative" }}>
                          {name.slice(0, 1).toUpperCase()}
                          {onlineIds.includes(pp.id) && <span style={{ position: "absolute", right: -1, bottom: -1, width: 9, height: 9, borderRadius: "50%", background: "var(--green)", border: "2px solid var(--card)" }} />}
                        </span>
                        <span className="nm">{name} <span className="sub" style={{ fontSize: 11 }}>· {pp.solved} solved</span></span>
                        <span className="mono" style={{ color: "var(--brand-d)", fontWeight: 700 }}>{pp.score}</span>
                      </div>
                    );
                  })
                ) : (
                  <div className="sub" style={{ padding: "8px 0" }}>Connecting to the live room…</div>
                )}
              </div>
            </div>
          </div>
        </div>
        </>)}
      </section>

      {/* ── HISTORY ── */}
      <section className={`view${view === "history" ? " on" : ""}`}>
        <div className="card">
          <h3><svg className="ico sm"><use href="#cc-history" /></svg> Your contests</h3>
          <div className="desc">Every contest you&apos;ve created.</div>
          <div className="tbl-wrap"><table>
            <thead><tr><th>Contest</th><th>Created</th><th>Platform</th><th>Duration</th><th>Status</th><th></th></tr></thead>
            <tbody>
              {loadingContests ? (
                <tr><td colSpan={6} className="sub" style={{ padding: 16 }}>Loading…</td></tr>
              ) : serverContests.length === 0 ? (
                <tr><td colSpan={6}><div className="empty">No contests yet.</div></td></tr>
              ) : serverContests.map((c) => (
                <tr key={c.id}>
                  <td style={{ fontWeight: 600 }}>{c.name}</td>
                  <td className="mono" style={{ color: "var(--faint)" }}>{fmtDate(c.createdAt)}</td>
                  <td><span className="who"><PlatIcon k={platKey(c.platform)} />{platName[platKey(c.platform)]}</span></td>
                  <td className="mono">{c.durationMin}m</td>
                  <td>{statusPill(c.status)}</td>
                  <td><button className="btn ghost sm" title="Delete contest" onClick={() => removeContest(c.id)}><svg className="ico sm"><use href="#cc-x" /></svg></button></td>
                </tr>
              ))}
            </tbody>
          </table></div>
        </div>
      </section>

      {/* ── COMPARE ── */}
      <section className={`view${view === "compare" ? " on" : ""}`}>
        <div className="card">
          <h3><svg className="ico sm"><use href="#cc-users" /></svg> Compare with a friend</h3>
          <div className="desc">Enter your friend&apos;s Overlay handle (or profile link) to compare your synced coding stats.</div>
          <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
            <input className="in" value={friendId} placeholder="e.g. @friend_handle" style={{ flex: 1, minWidth: 200 }} onChange={(e) => setFriendId(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { loadFriend(); e.preventDefault(); } }} />
            <button className="btn brand" onClick={loadFriend} disabled={cmpBusy}>{cmpBusy ? "Loading…" : "Load & compare"}</button>
          </div>
          {cmpErr && <div className="sub" style={{ color: "var(--rose-d)", marginTop: 8 }}>{cmpErr}</div>}
        </div>

        {cmp && (
          <div className="card">
            <div className="cmprow" style={{ borderTop: "none" }}>
              <div className="who" style={{ justifyContent: "flex-end" }}><b>You</b><span className="av" style={{ background: "linear-gradient(135deg,var(--brand),var(--rose))" }}>U</span></div>
              <div className="lab">vs</div>
              <div className="who"><span className="av" style={{ background: "linear-gradient(135deg,var(--blue),var(--green))" }}>{cmp.name[0].toUpperCase()}</span><b>{cmp.name}</b></div>
            </div>
            <div>
              {cmp.rows.map(([lab, a, b, type], i) => {
                const pa = parseFloat(String(a)), pb = parseFloat(String(b));
                const aw = type !== "txt" && pa > pb ? "win" : "";
                const bw = type !== "txt" && pb > pa ? "win" : "";
                return (
                  <div className="cmprow" key={i}><div className={`v l ${aw}`}>{a}</div><div className="lab">{lab}</div><div className={`v ${bw}`}>{b}</div></div>
                );
              })}
            </div>
            <div style={{ marginTop: 18 }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: "var(--faint)", textTransform: "uppercase", letterSpacing: ".04em", marginBottom: 10 }}>Platform performance</div>
              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                {(() => { const max = Math.max(...cmp.chart.flatMap((d) => [d[1], d[2]])); return cmp.chart.map(([lab, a, b]) => (
                  <div key={lab}>
                    <div className="row" style={{ justifyContent: "space-between", fontSize: 12, marginBottom: 5 }}><span style={{ fontWeight: 600 }}>{lab}</span><span className="mono" style={{ color: "var(--faint)" }}>{a} vs {b}</span></div>
                    <div className="row" style={{ gap: 6 }}>
                      <div className="bar" style={{ flex: 1 }}><i style={{ width: `${(a / max) * 100}%`, background: "var(--brand)" }} /></div>
                      <div className="bar" style={{ flex: 1 }}><i style={{ width: `${(b / max) * 100}%`, background: "var(--blue)" }} /></div>
                    </div>
                  </div>
                )); })()}
                <div className="row" style={{ gap: 16, fontSize: 12, marginTop: 4 }}>
                  <span className="row" style={{ gap: 6 }}><span style={{ width: 12, height: 8, borderRadius: 3, background: "var(--brand)", display: "inline-block" }}></span>You</span>
                  <span className="row" style={{ gap: 6 }}><span style={{ width: 12, height: 8, borderRadius: 3, background: "var(--blue)", display: "inline-block" }}></span>Friend</span>
                </div>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* ── POST-CONTEST ── */}
      <section className={`view${view === "analysis" ? " on" : ""}`}>
        {(() => {
          const board = liveBoard || [];
          const contestName = serverContests.find((c) => c.id === activeContestId)?.name || "Latest contest";
          if (board.length === 0) {
            return (
              <div className="card">
                <h3><svg className="ico sm"><use href="#cc-trophy" /></svg> Post-contest analysis</h3>
                <div className="empty">Finish or join a live contest to see real standings, scores and badges here.</div>
              </div>
            );
          }
          const top = board[0];
          const mostSolved = [...board].sort((a, b) => b.solved - a.solved)[0];
          const perfect = board.find((b) => b.solved >= probs.length && probs.length > 0);
          const nm = (b: LeaderRow) => b.displayName || b.handle;
          return (
            <>
              <div className="card">
                <h3><svg className="ico sm"><use href="#cc-trophy" /></svg> Post-contest analysis</h3>
                <div className="desc">{contestName} · {board.length} participants · {probs.length} problems</div>
                <div style={{ fontSize: 12, fontWeight: 700, color: "var(--faint)", textTransform: "uppercase", letterSpacing: ".04em", margin: "6px 0 12px" }}>Final scores</div>
                <ScoreBars board={board} />
              </div>

              <div className="card">
                <h3><svg className="ico sm"><use href="#cc-bolt" /></svg> Badges awarded</h3>
                <div className="desc">Based on the final results.</div>
                <div className="badges">
                  <div className="badge"><div className="hex" style={{ background: "linear-gradient(135deg,var(--brand),var(--brand-d))" }}>🏆</div><div className="bt">Top Scorer</div><div className="bm">{nm(top)} · {top.score} pts</div></div>
                  <div className="badge"><div className="hex" style={{ background: "linear-gradient(135deg,var(--amber),var(--amber-d))" }}>✅</div><div className="bt">Most Solved</div><div className="bm">{nm(mostSolved)} · {mostSolved.solved} solved</div></div>
                  {perfect && <div className="badge"><div className="hex" style={{ background: "linear-gradient(135deg,var(--green),#0f7a48)" }}>✨</div><div className="bt">Perfect Run</div><div className="bm">{nm(perfect)} · all solved</div></div>}
                </div>
              </div>

              <div className="card">
                <h3><svg className="ico sm"><use href="#cc-users" /></svg> Final standings</h3>
                <div className="tbl-wrap"><table>
                  <thead><tr><th>#</th><th>Participant</th><th>Score</th><th>Solved</th></tr></thead>
                  <tbody>
                    {board.map((r, i) => (
                      <tr key={r.id}>
                        <td><span className={`rank ${i < 3 ? ["g1", "g2", "g3"][i] : ""}`}>{i + 1}</span></td>
                        <td><span className="who"><span className="av" style={{ background: AVCOL[i % 4] }}>{nm(r).charAt(0).toUpperCase()}</span>{nm(r)}</span></td>
                        <td className="mono">{r.score}</td><td className="mono">{r.solved}{probs.length ? `/${probs.length}` : ""}</td>
                      </tr>
                    ))}
                  </tbody>
                </table></div>
              </div>
            </>
          );
        })()}
      </section>

      {/* ── AI ASSISTANT ── */}
      <section className={`view${view === "ai" ? " on" : ""}`}>
        <div className="grid g-2">
          <div className="card">
            <h3><svg className="ico sm"><use href="#cc-bot" /></svg> AI coding assistant</h3>
            <div className="desc">Get hints and approaches — full solutions only on request.</div>
            <div className="field"><label className="fl">Problem</label>
              <input className="in" list="cc-ai-probs" value={aiProb} maxLength={200} placeholder="Problem name or link, e.g. Number of Islands" onChange={(e) => setAiProb(e.target.value)} />
              <datalist id="cc-ai-probs">{probs.map((p, i) => <option key={i} value={p.n} />)}</datalist>
            </div>
            <div className="field"><label className="fl">Your code <span className="sub">(optional, for “Analyze my mistake”)</span></label>
              <textarea className="editor" spellCheck={false} style={{ minHeight: 110, fontSize: 13 }} value={aiCode} maxLength={1500} placeholder="Paste your attempt here" onChange={(e) => setAiCode(e.target.value)} />
            </div>
            <div className="field"><label className="fl">Hint level</label>
              <div className="seg">
                {[["beginner", "Beginner"], ["intermediate", "Intermediate"], ["advanced", "Advanced"]].map(([l, lbl]) => (
                  <button key={l} className={aiLevel === l ? "on" : ""} onClick={() => setAiLevel(l)}>{lbl}</button>
                ))}
              </div>
            </div>
            <div className="row" style={{ flexWrap: "wrap", gap: 8 }}>
              <button className="btn sm" onClick={() => aiAsk("explain")} disabled={aiBusy}>Explain problem</button>
              <button className="btn sm" onClick={() => aiAsk("hint")} disabled={aiBusy}>Give a hint</button>
              <button className="btn sm" onClick={() => aiAsk("approach")} disabled={aiBusy}>Suggest approach</button>
              <button className="btn sm" onClick={() => aiAsk("mistake")} disabled={aiBusy}>Analyze my mistake</button>
              <button className="btn sm" style={{ borderColor: "var(--rose-soft)", color: "var(--rose-d)" }} onClick={() => aiAsk("solution")} disabled={aiBusy}>Reveal full solution</button>
            </div>
          </div>

          <div className="card">
            <h3><svg className="ico sm"><use href="#cc-bot" /></svg> Assistant</h3>
            <div className="desc">Powered by Overlay&apos;s free AI. Hints first, full solutions only when you ask.</div>
            <div className="chat" ref={aiChatRef}>
              {aiChat.map((m, i) => (
                <div className={`msg ${m.who === "me" ? "me" : "ai"}`} key={i}>
                  {m.label && <div className="lvl">{m.label}</div>}
                  {m.md ? <div className="md"><ReactMarkdown>{m.text}</ReactMarkdown></div> : <span dangerouslySetInnerHTML={{ __html: m.text }} />}
                </div>
              ))}
              {aiBusy && <div className="msg ai"><span className="sub">Thinking…</span></div>}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

// Post-contest score line chart (SVG), ported from the prototype's lineChart().
// Real final-score bar chart from the persisted contest leaderboard.
function ScoreBars({ board }: { board: LeaderRow[] }) {
  const max = Math.max(1, ...board.map((b) => b.score));
  const colors = ["var(--brand)", "var(--blue)", "var(--amber)", "var(--green)", "var(--rose)", "var(--accent-2)"];
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {board.map((b, i) => {
        const name = b.displayName || b.handle;
        return (
          <div className="row" style={{ gap: 10, alignItems: "center" }} key={b.id}>
            <span style={{ width: 96, fontSize: 12, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{name}</span>
            <div style={{ flex: 1, background: "var(--paper)", borderRadius: 6, height: 16, overflow: "hidden" }}>
              <div style={{ width: `${(b.score / max) * 100}%`, height: "100%", background: colors[i % colors.length], borderRadius: 6, transition: "width .3s" }} />
            </div>
            <span className="mono" style={{ width: 46, textAlign: "right", fontWeight: 700, color: "var(--brand-d)" }}>{b.score}</span>
          </div>
        );
      })}
    </div>
  );
}
