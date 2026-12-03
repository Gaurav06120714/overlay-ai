"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import type * as Monaco from "monaco-editor";
import { runCode, type CaseResult } from "@/lib/codeRunner";
import { usePlan } from "@/lib/usePlan";

const MonacoEditor = dynamic(() => import("@monaco-editor/react").then((m) => m.Editor), {
  ssr: false,
  loading: () => <div style={{ padding: 20, color: "var(--faint)", fontSize: 13 }}>Loading editor…</div>,
});

// Flip to true to gate the compiler behind PRO (shows the locked preview to free users).
const LOCK_COMPILER = false;

type Lang = { id: string; label: string; monaco: string; browser: boolean; file: string; tile: string; starter: string };
const LANGUAGES: Lang[] = [
  { id: "python", label: "Python 3", monaco: "python", browser: true, file: "main.py", tile: "Py", starter: "import sys\n\ndef main():\n    data = sys.stdin.read().split()\n    print(sum(int(x) for x in data) if data else 'Hello, Overlay')\n\nmain()\n" },
  { id: "javascript", label: "JavaScript", monaco: "javascript", browser: true, file: "main.js", tile: "JS", starter: "const nums = require('fs').readFileSync(0, 'utf8').trim().split(/\\s+/).filter(Boolean);\nconsole.log(nums.length ? nums.reduce((a, b) => a + Number(b), 0) : 'Hello, Overlay');\n" },
  { id: "typescript", label: "TypeScript", monaco: "typescript", browser: false, file: "main.ts", tile: "TS", starter: "const nums: number[] = require('fs').readFileSync(0, 'utf8').trim().split(/\\s+/).filter(Boolean).map(Number);\nconsole.log(nums.length ? nums.reduce((a, b) => a + b, 0) : 'Hello, Overlay');\n" },
  { id: "cpp", label: "C++", monaco: "cpp", browser: false, file: "main.cpp", tile: "C++", starter: "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    long long x, s = 0;\n    while (cin >> x) s += x;\n    cout << s << \"\\n\";\n}\n" },
  { id: "c", label: "C", monaco: "c", browser: false, file: "main.c", tile: "C", starter: "// Online C compiler to run C program online\n#include <stdio.h>\n\nint main() {\n    long long x, s = 0;\n    while (scanf(\"%lld\", &x) == 1) s += x;\n    printf(\"%lld\\n\", s);\n    return 0;\n}\n" },
  { id: "java", label: "Java", monaco: "java", browser: false, file: "Main.java", tile: "Jv", starter: "import java.util.*;\n\npublic class Main {\n    public static void main(String[] a) {\n        Scanner s = new Scanner(System.in);\n        long t = 0;\n        while (s.hasNextLong()) t += s.nextLong();\n        System.out.println(t);\n    }\n}\n" },
  { id: "go", label: "Go", monaco: "go", browser: false, file: "main.go", tile: "Go", starter: "package main\n\nimport (\n    \"bufio\"\n    \"fmt\"\n    \"os\"\n)\n\nfunc main() {\n    r := bufio.NewReader(os.Stdin)\n    var x, s int64\n    for {\n        if _, e := fmt.Fscan(r, &x); e != nil {\n            break\n        }\n        s += x\n    }\n    fmt.Println(s)\n}\n" },
  { id: "rust", label: "Rust", monaco: "rust", browser: false, file: "main.rs", tile: "Rs", starter: "use std::io::Read;\n\nfn main() {\n    let mut s = String::new();\n    std::io::stdin().read_to_string(&mut s).unwrap();\n    let t: i64 = s.split_whitespace().map(|x| x.parse::<i64>().unwrap_or(0)).sum();\n    println!(\"{}\", t);\n}\n" },
  { id: "csharp", label: "C#", monaco: "csharp", browser: false, file: "Main.cs", tile: "C#", starter: "using System;\nusing System.Linq;\n\nclass P {\n    static void Main() {\n        var d = Console.In.ReadToEnd().Split(new[] {' ', '\\n', '\\r', '\\t'}, StringSplitOptions.RemoveEmptyEntries);\n        Console.WriteLine(d.Sum(x => long.Parse(x)));\n    }\n}\n" },
];

const STATUS_COLORS: Record<string, string> = {
  Success: "#16a34a", Accepted: "#16a34a",
  "Wrong Answer": "#dc2626", "Runtime Error": "#dc2626", "Compilation Error": "#dc2626", Error: "#dc2626",
  "Time Limit Exceeded": "#d97706", "Memory Limit Exceeded": "#d97706",
};

type LogLine = { t: string; text: string; kind: "info" | "ok" | "err" };
const now = () => new Date().toLocaleTimeString("en-GB");

// Brace-depth reindenter for C-like languages (no logic change, whitespace only).
// ponytail: naive brace counter, swap for a real clang-format/prettier backend if needed.
function reindentCLike(src: string, unit = "    "): string {
  let depth = 0;
  return src.split("\n").map((raw) => {
    const line = raw.trim();
    if (!line) return "";
    const closers = (line.match(/^[)}\]]+/) || [""])[0].length;
    const indent = Math.max(0, depth - closers);
    const out = unit.repeat(indent) + line;
    let d = 0;
    for (const ch of line) { if ("([{".includes(ch)) d++; else if (")]}".includes(ch)) d--; }
    depth = Math.max(0, depth + d);
    return out;
  }).join("\n");
}

export default function CompilerPage() {
  const { isPro, loading: planLoading } = usePlan();
  const locked = LOCK_COMPILER && !isPro && !planLoading;

  const [langId, setLangId] = useState("c");
  const lang = useMemo(() => LANGUAGES.find((l) => l.id === langId)!, [langId]);
  const [code, setCode] = useState(LANGUAGES.find((l) => l.id === "c")!.starter);
  const [savedCode, setSavedCode] = useState(code);
  const [stdin, setStdin] = useState("1 2 3 4");
  const [result, setResult] = useState<CaseResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [logs, setLogs] = useState<LogLine[]>([]);
  const [busy, setBusy] = useState(false);

  const [editorPct, setEditorPct] = useState(58);
  const [fullscreen, setFullscreen] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showLang, setShowLang] = useState(false);
  const [opts, setOpts] = useState({ minimap: true, whitespace: false, wrap: false, fontSize: 14 });
  const [dark, setDark] = useState(false);

  const editorRef = useRef<Monaco.editor.IStandaloneCodeEditor | null>(null);
  const monacoRef = useRef<typeof Monaco | null>(null);
  const splitRef = useRef<HTMLDivElement>(null);
  const outRef = useRef<HTMLDivElement>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const codeRef = useRef(code);
  codeRef.current = code;

  const dirty = code !== savedCode;

  // Follow the Overlay app theme only (it toggles via data-theme="dark" and
  // ignores the OS prefers-color-scheme), so the editor stays light by default.
  useEffect(() => {
    const root = document.documentElement;
    const compute = () => root.getAttribute("data-theme") === "dark";
    setDark(compute());
    const mo = new MutationObserver(() => setDark(compute()));
    mo.observe(root, { attributes: true, attributeFilter: ["data-theme"] });
    return () => mo.disconnect();
  }, []);

  useEffect(() => { monacoRef.current?.editor.setTheme(dark ? "cv-dark" : "cv-light"); }, [dark]);

  // Intercept Cmd/Ctrl+S at the window level so the browser's save dialog never opens.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") { e.preventDefault(); setSavedCode(codeRef.current); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const clearMarkers = useCallback(() => {
    const m = monacoRef.current, ed = editorRef.current;
    if (m && ed?.getModel()) m.editor.setModelMarkers(ed.getModel()!, "judge", []);
  }, []);

  function pickLang(id: string) {
    const next = LANGUAGES.find((l) => l.id === id)!;
    setCode((cur) => {
      const fresh = cur === lang.starter || cur.trim() === "";
      if (fresh) setSavedCode(next.starter);
      return fresh ? next.starter : cur;
    });
    setLangId(id);
    setResult(null); setError(null); setStatus(null);
    clearMarkers();
  }

  function newFile() {
    setCode(lang.starter); setSavedCode(lang.starter);
    setResult(null); setError(null); setStatus(null); clearMarkers();
    editorRef.current?.focus();
  }

  function format() {
    if (locked) return;
    const ed = editorRef.current;
    if (!ed) return;
    if (langId === "javascript" || langId === "typescript") {
      ed.getAction("editor.action.formatDocument")?.run();
      return;
    }
    if (langId !== "python") {
      const formatted = reindentCLike(code);
      if (formatted !== code) setCode(formatted);
    }
    // Python: brace-reindent doesn't apply; leave logic untouched.
  }

  const onMount = useCallback((editor: Monaco.editor.IStandaloneCodeEditor, monaco: typeof Monaco) => {
    editorRef.current = editor;
    monacoRef.current = monaco;
    const softBg = dark ? "#17140f" : "#ffffff";
    monaco.editor.defineTheme("cv-dark", {
      base: "vs-dark", inherit: true, rules: [],
      colors: { "editor.background": "#17140f", "editorGutter.background": "#17140f", "editor.lineHighlightBackground": "#241f16", "editorLineNumber.foreground": "#6f6a5f", "editorLineNumber.activeForeground": "#e9c46a" },
    });
    monaco.editor.defineTheme("cv-light", {
      base: "vs", inherit: true, rules: [],
      colors: { "editor.background": "#ffffff", "editor.lineHighlightBackground": "#f5f2ea", "editorLineNumber.foreground": "#b7b0a1" },
    });
    monaco.editor.setTheme(dark ? "cv-dark" : "cv-light");
    void softBg;
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => runRef.current());
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => setSavedCode(codeRef.current));
    editor.addAction({
      id: "cv-format", label: "Format Code",
      keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.KeyF],
      run: () => formatRef.current(),
    });
  }, [dark]);

  // Stable refs so Monaco commands always call the latest closures.
  const runRef = useRef<() => void>(() => {});
  const formatRef = useRef<() => void>(() => {});

  const run = useCallback(async () => {
    if (busy || locked) return;
    setBusy(true); setResult(null); setError(null); setStatus("Running"); clearMarkers();
    // The code runs on a free remote compiler (Wandbox), which usually takes a few seconds even for tiny programs.
    const trail: LogLine[] = [{ t: now(), text: `Compiling ${lang.file} on the remote compiler (usually 3–6 s)…`, kind: "info" }, { t: now(), text: "Running…", kind: "info" }];
    setLogs(trail);
    try {
      const r = await runCode(langId, codeRef.current, [{ input: stdin }]);
      if (r.error) {
        setError(r.error);
        setStatus(/compil/i.test(r.error) ? "Compilation Error" : "Error");
        setLogs([...trail, { t: now(), text: r.error, kind: "err" }]);
        markError(r.error);
      } else {
        const c = r.cases[0] ?? null;
        setResult(c);
        const label = c?.error ? "Runtime Error"
          : c?.verdict === "compilation_error" ? "Compilation Error"
          : c?.verdict === "time_limit_exceeded" ? "Time Limit Exceeded"
          : c?.verdict === "accepted" ? "Accepted" : "Success";
        setStatus(label);
        setLogs([...trail, { t: now(), text: c?.error ? "Runtime error" : label, kind: c?.error ? "err" : "ok" }]);
        if (c?.error) markError(c.error);
      }
    } catch {
      setError("Something went wrong running your code."); setStatus("Error");
      setLogs([...trail, { t: now(), text: "Execution failed", kind: "err" }]);
    } finally {
      setBusy(false);
    }
  }, [busy, locked, lang.file, langId, stdin, clearMarkers]);

  function markError(msg: string) {
    const m = monacoRef.current, ed = editorRef.current, model = ed?.getModel();
    if (!m || !model) return;
    const lineMatch = msg.match(/(?:line |:)(\d+)/i);
    const line = Math.min(Math.max(parseInt(lineMatch?.[1] ?? "1", 10) || 1, 1), model.getLineCount());
    m.editor.setModelMarkers(model, "judge", [{
      startLineNumber: line, endLineNumber: line, startColumn: 1, endColumn: model.getLineMaxColumn(line),
      message: msg.split("\n")[0].slice(0, 300), severity: m.MarkerSeverity.Error,
    }]);
  }

  runRef.current = run;
  formatRef.current = format;

  // Auto-scroll Output & Logs to the newest result.
  useEffect(() => { if (outRef.current) outRef.current.scrollTop = outRef.current.scrollHeight; }, [result, error]);
  useEffect(() => { if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight; }, [logs]);

  // Drag-to-resize the editor / panels split.
  function startDrag(e: React.PointerEvent) {
    e.preventDefault();
    const move = (ev: PointerEvent) => {
      const box = splitRef.current?.getBoundingClientRect();
      if (!box) return;
      const pct = ((ev.clientX - box.left) / box.width) * 100;
      setEditorPct(Math.min(78, Math.max(30, pct)));
    };
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  const editorOptions: Monaco.editor.IStandaloneEditorConstructionOptions = {
    fontSize: opts.fontSize,
    fontFamily: "var(--mono, ui-monospace, SFMono-Regular, Menlo, monospace)",
    lineHeight: 1.6,
    minimap: { enabled: opts.minimap, scale: 1, renderCharacters: true, maxColumn: 90 },
    renderWhitespace: opts.whitespace ? "all" : "selection",
    wordWrap: opts.wrap ? "on" : "off",
    lineNumbers: "on",
    folding: true,
    matchBrackets: "always",
    autoClosingBrackets: "always",
    autoClosingQuotes: "always",
    autoClosingOvertype: "always",
    autoIndent: "full",
    autoSurround: "languageDefined",
    bracketPairColorization: { enabled: true },
    renderLineHighlight: "all",
    cursorBlinking: "smooth",
    cursorSmoothCaretAnimation: "on",
    smoothScrolling: true,
    scrollBeyondLastLine: false,
    tabSize: 4,
    insertSpaces: true,
    padding: { top: 14, bottom: 14 },
    suggestOnTriggerCharacters: true,
    quickSuggestions: true,
    readOnly: locked,
    scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10 },
    automaticLayout: true,
  };

  const ide = (
    <div className="cl-ide" style={{
      flex: 1, minHeight: 0, display: "flex", flexDirection: "column",
      background: "var(--card)", border: "1px solid var(--border-2)", borderRadius: 14, overflow: "hidden",
    }}>
      {/* Toolbar */}
      <div className="cl-toolbar" style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 10px", borderBottom: "1px solid var(--border)", background: "var(--paper)", flexWrap: "wrap" }}>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 8, padding: "5px 12px", borderRadius: 8, background: "var(--card)", border: "1px solid var(--border-2)", fontSize: 13, fontFamily: "var(--mono, monospace)" }}>
          {lang.file}
          <span title={dirty ? "Unsaved changes" : "Saved"} style={{ width: 8, height: 8, borderRadius: 999, background: dirty ? "var(--brand)" : "transparent", border: dirty ? "none" : "1px solid var(--border-2)", display: "inline-block" }} />
        </span>

        <IconBtn label="New file" onClick={newFile}><PlusIcon /></IconBtn>
        <IconBtn label="Format code (⇧⌘F)" onClick={format} disabled={locked}><WandIcon /></IconBtn>
        <IconBtn label={fullscreen ? "Exit fullscreen" : "Fullscreen"} onClick={() => setFullscreen((v) => !v)}><ExpandIcon /></IconBtn>
        <div style={{ position: "relative" }}>
          <IconBtn label="Settings" onClick={() => setShowSettings((v) => !v)} active={showSettings}><GearIcon /></IconBtn>
          {showSettings && (
            <div role="dialog" aria-label="Compiler settings" style={{ position: "absolute", top: 40, right: 0, zIndex: 40, width: 210, background: "var(--card)", border: "1px solid var(--border-2)", borderRadius: 10, boxShadow: "0 10px 30px rgba(0,0,0,.18)", padding: 10, fontFamily: "var(--font, inherit)" }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: "var(--muted)", padding: "2px 4px 8px" }}>Editor settings</div>
              <Toggle label="Minimap" on={opts.minimap} set={(v) => setOpts((o) => ({ ...o, minimap: v }))} />
              <Toggle label="Show whitespace" on={opts.whitespace} set={(v) => setOpts((o) => ({ ...o, whitespace: v }))} />
              <Toggle label="Word wrap" on={opts.wrap} set={(v) => setOpts((o) => ({ ...o, wrap: v }))} />
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "6px 4px", fontSize: 13 }}>
                <span>Font size</span>
                <span style={{ display: "inline-flex", gap: 6 }}>
                  <button type="button" onClick={() => setOpts((o) => ({ ...o, fontSize: Math.max(11, o.fontSize - 1) }))} style={miniBtn}>–</button>
                  <span style={{ minWidth: 18, textAlign: "center", fontFamily: "var(--mono, monospace)" }}>{opts.fontSize}</span>
                  <button type="button" onClick={() => setOpts((o) => ({ ...o, fontSize: Math.min(22, o.fontSize + 1) }))} style={miniBtn}>+</button>
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Compact language picker */}
        <div style={{ position: "relative" }}>
          <button type="button" onClick={() => setShowLang((v) => !v)} aria-label="Language" aria-haspopup="listbox" aria-expanded={showLang}
            style={{ height: 34, display: "inline-flex", alignItems: "center", gap: 7, padding: "0 11px", borderRadius: 8, cursor: "pointer", border: `1px solid ${showLang ? "var(--brand)" : "var(--border-2)"}`, background: showLang ? "var(--brand-soft)" : "var(--card)", color: "var(--ink)", fontSize: 13, fontWeight: 600, fontFamily: "inherit" }}>
            {lang.label}
            <ChevronIcon />
          </button>
          {showLang && (
            <div role="listbox" aria-label="Select language" style={{ position: "absolute", top: 40, left: 0, zIndex: 40, width: 190, maxHeight: 320, overflowY: "auto", background: "var(--card)", border: "1px solid var(--border-2)", borderRadius: 10, boxShadow: "0 10px 30px rgba(0,0,0,.18)", padding: 6 }}>
              {LANGUAGES.map((l) => {
                const active = l.id === langId;
                return (
                  <button key={l.id} type="button" role="option" aria-selected={active} onClick={() => { pickLang(l.id); setShowLang(false); }}
                    style={{ display: "flex", width: "100%", alignItems: "center", gap: 9, padding: "7px 9px", borderRadius: 7, cursor: "pointer", border: "none", background: active ? "var(--brand-soft)" : "transparent", color: "var(--ink)", fontSize: 13, fontFamily: "inherit", textAlign: "left" }}>
                    <span style={{ width: 26, fontWeight: 700, fontSize: 11, color: active ? "var(--brand)" : "var(--muted)" }}>{l.tile}</span>
                    {l.label}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <button type="button" onClick={run} disabled={busy || locked} aria-label="Run code (⌘/Ctrl + Enter)"
          style={{ marginLeft: "auto", display: "inline-flex", alignItems: "center", gap: 8, padding: "8px 16px", borderRadius: 9, border: "none", cursor: busy || locked ? "default" : "pointer", background: busy || locked ? "var(--brand-d)" : "var(--brand)", color: "#fff", fontWeight: 700, fontSize: 13.5, fontFamily: "inherit" }}>
          {busy ? "Running…" : "Run"} <span aria-hidden>▶</span>
          <kbd style={{ fontSize: 10.5, opacity: 0.85, background: "rgba(255,255,255,.2)", borderRadius: 5, padding: "1px 5px", fontFamily: "var(--mono, monospace)" }}>⌘⏎</kbd>
        </button>
      </div>

      {/* Body: editor | divider | panels */}
      <div ref={splitRef} className="cl-body" style={{ flex: 1, minHeight: 0, display: "flex" }}>
        <div className="cl-editor" style={{ width: `${editorPct}%`, minWidth: 0, position: "relative" }}>
          <MonacoEditor
            language={lang.monaco}
            value={code}
            onChange={(v) => { setCode(v ?? ""); clearMarkers(); }}
            onMount={onMount}
            options={editorOptions}
            theme={dark ? "cv-dark" : "cv-light"}
            height="100%"
          />
          {locked && (
            <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 14, textAlign: "center", padding: 24, background: "color-mix(in srgb, var(--card) 72%, transparent)", backdropFilter: "blur(3px)" }}>
              <ShieldIcon />
              <div style={{ fontSize: 18, fontWeight: 800, color: "var(--ink)" }}>Compiler is a PRO feature</div>
              <div style={{ fontSize: 13.5, color: "var(--muted)", maxWidth: 360 }}>Preview the editor freely. Upgrade to run code across all languages with the sandboxed judge, execution time & memory, and formatting.</div>
              <a href="/rewards" style={{ marginTop: 4, padding: "10px 20px", borderRadius: 10, background: "var(--brand)", color: "#fff", fontWeight: 700, fontSize: 14, textDecoration: "none" }}>Upgrade to PRO</a>
            </div>
          )}
        </div>

        <div onPointerDown={startDrag} role="separator" aria-orientation="vertical" aria-label="Resize editor" title="Drag to resize"
          className="cl-divider"
          style={{ width: 6, cursor: "col-resize", background: "var(--border)", flex: "0 0 auto", position: "relative" }}>
          <span style={{ position: "absolute", top: "50%", left: "50%", transform: "translate(-50%,-50%)", width: 3, height: 26, borderRadius: 3, background: "var(--border-2)" }} />
        </div>

        <div className="cl-panels" style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
          <Panel title="Input (stdin)" grow={0}>
            <textarea value={stdin} onChange={(e) => setStdin(e.target.value)} spellCheck={false} aria-label="Standard input" placeholder="Optional input"
              style={{ width: "100%", resize: "vertical", minHeight: 64, border: "none", outline: "none", padding: "10px 14px", background: "var(--card)", color: "var(--ink)", fontFamily: "var(--mono, monospace)", fontSize: 13.5, lineHeight: 1.5 }} />
          </Panel>

          <Panel title="Output" grow={1} headerRight={
            <>
              {status && <span style={{ fontSize: 11, fontWeight: 700, color: "#fff", background: STATUS_COLORS[status] ?? "var(--muted)", padding: "2px 10px", borderRadius: 999 }}>{status}</span>}
              {(result?.timeMs != null || result?.memoryKb != null) && (
                <span style={{ fontSize: 11.5, color: "var(--faint)", fontFamily: "var(--mono, monospace)" }}>
                  {result?.timeMs != null ? `${result.timeMs} ms` : ""}{result?.memoryKb != null ? `  ·  ${Math.round(result.memoryKb / 1024)} MB` : ""}
                </span>
              )}
            </>
          }>
            <div ref={outRef} style={{ height: "100%", overflow: "auto", padding: "12px 14px", fontSize: 13.5, lineHeight: 1.55, fontFamily: "var(--mono, monospace)" }}>
              {error && <pre style={{ margin: 0, whiteSpace: "pre-wrap", overflowWrap: "anywhere", color: "#dc2626" }}>{error}</pre>}
              {!error && !result && <span style={{ color: "var(--faint)" }}>Run your code to see the output here.</span>}
              {!error && result && (<>
                {result.got && <pre style={{ margin: 0, whiteSpace: "pre-wrap", overflowWrap: "anywhere", color: "var(--ink)" }}>{result.got}</pre>}
                {result.error && <pre style={{ margin: "8px 0 0", whiteSpace: "pre-wrap", overflowWrap: "anywhere", color: "#dc2626", fontSize: 12.5 }}>{result.error}</pre>}
                {!result.got && !result.error && <span style={{ color: "var(--faint)" }}>(no output)</span>}
              </>)}
            </div>
          </Panel>

          <Panel title="Logs / Errors" grow={1} headerRight={
            <button type="button" onClick={() => setLogs([])} disabled={!logs.length}
              style={{ fontSize: 12, color: logs.length ? "var(--muted)" : "var(--faint)", background: "transparent", border: "1px solid var(--border-2)", borderRadius: 7, padding: "3px 10px", cursor: logs.length ? "pointer" : "default", fontFamily: "inherit" }}>Clear</button>
          }>
            <div ref={logRef} style={{ height: "100%", overflow: "auto", padding: "10px 14px", fontSize: 12.5, lineHeight: 1.7, fontFamily: "var(--mono, monospace)" }}>
              {logs.length === 0 && <span style={{ color: "var(--faint)" }}>No logs yet.</span>}
              {logs.map((l, i) => (
                <div key={i}><span style={{ color: "var(--faint)" }}>[{l.t}]</span>{" "}
                  <span style={{ color: l.kind === "ok" ? "#16a34a" : l.kind === "err" ? "#dc2626" : "var(--muted)" }}>{l.text}</span></div>
              ))}
            </div>
          </Panel>
        </div>
      </div>

      {/* Status bar */}
      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 12px", borderTop: "1px solid var(--border)", background: "var(--paper)", fontSize: 12.5, color: "var(--faint)", fontFamily: "var(--mono, monospace)" }}>
        <span style={{ width: 8, height: 8, borderRadius: 999, background: busy ? "var(--brand)" : "#16a34a", display: "inline-block" }} />
        {busy ? "Running…" : locked ? "Locked" : "Ready"}
        <span style={{ marginLeft: "auto" }}>{lang.label} · {lang.browser ? "in-browser" : "server judge"} · UTF-8 · Spaces: 4</span>
      </div>
    </div>
  );

  return (
    <>
      <div style={fullscreen
        ? { position: "fixed", inset: 0, zIndex: 60, padding: 12, background: "var(--paper)", display: "flex", flexDirection: "column" }
        : { display: "flex", flexDirection: "column", height: "calc(100vh - 132px)", minHeight: 540 }}>
        {ide}
      </div>

      <style>{`
        .cl-ide textarea::placeholder{ color: var(--faint); }
        .cl-divider:hover{ background: var(--brand) !important; }
        @media (max-width: 900px){
          .cl-body{ flex-direction: column; }
          .cl-editor{ width: 100% !important; min-height: 320px; }
          .cl-divider{ display: none; }
          .cl-panels{ min-height: 360px; }
        }
      `}</style>
    </>
  );
}

/* ── small presentational helpers ── */
const miniBtn: React.CSSProperties = { width: 22, height: 22, borderRadius: 6, border: "1px solid var(--border-2)", background: "var(--paper)", color: "var(--ink)", cursor: "pointer", fontSize: 13, lineHeight: 1 };

function IconBtn({ children, label, onClick, active, disabled }: { children: React.ReactNode; label: string; onClick: () => void; active?: boolean; disabled?: boolean }) {
  return (
    <button type="button" onClick={onClick} title={label} aria-label={label} disabled={disabled}
      style={{ width: 34, height: 34, display: "inline-flex", alignItems: "center", justifyContent: "center", borderRadius: 8, cursor: disabled ? "default" : "pointer", border: `1px solid ${active ? "var(--brand)" : "var(--border-2)"}`, background: active ? "var(--brand-soft)" : "var(--card)", color: disabled ? "var(--faint)" : "var(--muted)" }}>
      {children}
    </button>
  );
}

function Panel({ title, children, headerRight, grow }: { title: string; children: React.ReactNode; headerRight?: React.ReactNode; grow: number }) {
  return (
    <div style={{ flex: grow ? `${grow} 1 0` : "0 0 auto", minHeight: 0, display: "flex", flexDirection: "column", borderTop: "1px solid var(--border)" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, height: 38, flex: "0 0 auto", padding: "0 12px", borderBottom: "1px solid var(--border)", background: "var(--paper)" }}>
        <span style={{ fontSize: 13, fontWeight: 600, color: "var(--ink)" }}>{title}</span>
        <span style={{ marginLeft: "auto", display: "inline-flex", alignItems: "center", gap: 10 }}>{headerRight}</span>
      </div>
      <div style={{ flex: 1, minHeight: 0 }}>{children}</div>
    </div>
  );
}

function Toggle({ label, on, set }: { label: string; on: boolean; set: (v: boolean) => void }) {
  return (
    <button type="button" onClick={() => set(!on)} style={{ display: "flex", width: "100%", alignItems: "center", justifyContent: "space-between", padding: "6px 4px", background: "transparent", border: "none", cursor: "pointer", fontSize: 13, color: "var(--ink)", fontFamily: "inherit" }}>
      <span>{label}</span>
      <span style={{ width: 34, height: 20, borderRadius: 999, background: on ? "var(--brand)" : "var(--border-2)", position: "relative", transition: "background .15s" }}>
        <span style={{ position: "absolute", top: 2, left: on ? 16 : 2, width: 16, height: 16, borderRadius: 999, background: "#fff", transition: "left .15s" }} />
      </span>
    </button>
  );
}

/* ── inline icons (no icon dep needed) ── */
const iconProps = { width: 17, height: 17, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
const PlusIcon = () => <svg {...iconProps}><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></svg>;
const ChevronIcon = () => <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" style={{ opacity: 0.55 }}><polyline points="6 9 12 15 18 9" /></svg>;
const WandIcon = () => <svg {...iconProps}><path d="M15 4V2M15 10V8M11 6H9M21 6h-2M17.8 8.8l1.4 1.4M12.2 3.2l1.4 1.4M17.8 3.2l-1.4 1.4M3 21l9-9" /></svg>;
const ExpandIcon = () => <svg {...iconProps}><polyline points="15 3 21 3 21 9" /><polyline points="9 21 3 21 3 15" /><line x1="21" y1="3" x2="14" y2="10" /><line x1="3" y1="21" x2="10" y2="14" /></svg>;
const GearIcon = () => <svg {...iconProps}><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" /></svg>;
const ShieldIcon = () => <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="var(--brand)" strokeWidth="2" strokeLinejoin="round"><path d="M12 2l8 4v6c0 5-3.4 8.5-8 10-4.6-1.5-8-5-8-10V6l8-4z" /></svg>;
