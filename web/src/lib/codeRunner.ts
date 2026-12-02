// In-browser code runner for CodeContest — real execution, no backend, no keys.
// JavaScript runs in a sandboxed Web Worker (with a timeout for infinite loops);
// Python runs via Pyodide (loaded from CDN on first use). Model is stdin → stdout,
// the universal competitive-programming judge shape: the program reads input and
// prints output; we compare trimmed stdout to the expected output per test case.

import { apiFetch } from "@/utils/api";

export type TestCase = { input: string; expected?: string };
export type CaseResult = {
  pass: boolean;
  input: string;
  expected?: string;
  got: string;
  error?: string;
  // Populated by the server judge (Judge0): verdict + resource usage.
  verdict?: string;
  timeMs?: number;
  memoryKb?: number;
};
export type RunResult = { cases: CaseResult[]; error?: string };

// Worker source: runs the user's JS per test with a captured console.log + readline().
const JS_WORKER = `
self.onmessage = function (e) {
  var tests = e.data.tests, source = e.data.source, out = [];
  for (var i = 0; i < tests.length; i++) {
    var t = tests[i], buf = "", lines = String(t.input || "").split("\\n"), li = 0;
    var readline = function(){ return li < lines.length ? lines[li++] : ""; };
    self.console.log = function(){ buf += Array.prototype.slice.call(arguments).map(String).join(" ") + "\\n"; };
    try {
      var fn = new Function("print", "readline", "input", source + "\\n");
      fn(self.console.log, readline, readline);
      var got = buf.replace(/\\s+$/, "");
      out.push({ pass: t.expected == null ? true : got === String(t.expected).trim(), input: t.input, expected: t.expected, got: got });
    } catch (err) {
      out.push({ pass: false, input: t.input, expected: t.expected, got: "", error: String((err && err.message) || err) });
    }
  }
  self.postMessage(out);
};
`;

function runJs(source: string, tests: TestCase[]): Promise<RunResult> {
  return new Promise((resolve) => {
    let worker: Worker;
    try {
      const url = URL.createObjectURL(new Blob([JS_WORKER], { type: "application/javascript" }));
      worker = new Worker(url);
    } catch {
      resolve({ cases: [], error: "In-browser runner unavailable in this environment." });
      return;
    }
    const timeout = setTimeout(() => {
      worker.terminate();
      resolve({ cases: [], error: "Timed out after 4s (possible infinite loop)." });
    }, 4000);
    worker.onmessage = (e) => { clearTimeout(timeout); worker.terminate(); resolve({ cases: e.data as CaseResult[] }); };
    worker.onerror = (e) => { clearTimeout(timeout); worker.terminate(); resolve({ cases: [], error: e.message }); };
    worker.postMessage({ source, tests });
  });
}

// ── Pyodide (Python), lazy-loaded once from CDN ──
let pyodidePromise: Promise<unknown> | null = null;
const PY_VERSION = "v0.26.4";

function loadPyodide(): Promise<{ runPythonAsync: (s: string) => Promise<unknown>; globals: { get: (k: string) => unknown } }> {
  if (pyodidePromise) return pyodidePromise as never;
  pyodidePromise = new Promise((resolve, reject) => {
    const w = window as unknown as { loadPyodide?: (o?: unknown) => Promise<unknown> };
    const init = () =>
      (window as unknown as { loadPyodide: (o?: unknown) => Promise<unknown> })
        .loadPyodide({ indexURL: `https://cdn.jsdelivr.net/pyodide/${PY_VERSION}/full/` })
        .then(resolve, reject);
    if (w.loadPyodide) { init(); return; }
    const s = document.createElement("script");
    s.src = `https://cdn.jsdelivr.net/pyodide/${PY_VERSION}/full/pyodide.js`;
    s.onload = init;
    s.onerror = () => reject(new Error("Could not load the Python runtime."));
    document.head.appendChild(s);
  });
  return pyodidePromise as never;
}

async function runPython(source: string, tests: TestCase[]): Promise<RunResult> {
  let py: { runPythonAsync: (s: string) => Promise<unknown>; globals: { get: (k: string) => unknown } };
  try {
    py = await loadPyodide();
  } catch (e) {
    return { cases: [], error: e instanceof Error ? e.message : "Python runtime failed to load." };
  }
  const cases: CaseResult[] = [];
  for (const t of tests) {
    // Run the user's source via exec() (compiled as-is — NO re-indentation), so
    // the program runs exactly as written and any syntax/runtime error is caught
    // and reported cleanly instead of a Pyodide-internal traceback.
    const wrapped =
      `import sys, io, traceback\n` +
      `sys.stdin = io.StringIO(${JSON.stringify(t.input || "")})\n` +
      `_out = io.StringIO(); _err = io.StringIO()\n` +
      `sys.stdout = _out; sys.stderr = _err\n` +
      `try:\n    exec(compile(${JSON.stringify(source)}, "<solution>", "exec"), {"__name__": "__main__"})\n` +
      `except Exception:\n    traceback.print_exc(file=_err)\n` +
      `sys.stdout = sys.__stdout__; sys.stderr = sys.__stderr__\n` +
      `_result = _out.getvalue(); _error = _err.getvalue()\n`;
    try {
      await py.runPythonAsync(wrapped);
      const got = String(py.globals.get("_result") ?? "").replace(/\s+$/, "");
      const err = String(py.globals.get("_error") ?? "").trim();
      cases.push({ pass: t.expected == null ? !err : got === String(t.expected).trim(), input: t.input, expected: t.expected, got, error: err || undefined });
    } catch (e) {
      cases.push({ pass: false, input: t.input, expected: t.expected, got: "", error: e instanceof Error ? e.message : String(e) });
    }
  }
  return { cases };
}

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api";

// Compiled languages (C++/Java/…) run on the server judge (Judge0/Wandbox/Piston).
// Uses the shared apiFetch wrapper so cookies + CSRF token + refresh are handled
// (a raw fetch is missing the CSRF header and 403s).
async function runServer(lang: string, source: string, tests: TestCase[]): Promise<RunResult> {
  try {
    const res = await apiFetch(`${API_URL}/judge/run`, {
      method: "POST",
      body: JSON.stringify({ lang, source, tests }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      // The backend's error field may be a string or a { code, message } object.
      const e = (data as { error?: unknown }).error;
      const msg = typeof e === "string" ? e : (e as { message?: string } | undefined)?.message;
      return { cases: [], error: msg || `Could not run ${lang} on the server judge.` };
    }
    return data as RunResult;
  } catch {
    return { cases: [], error: `Couldn't reach the server judge for ${lang}. Python & JavaScript run in-browser.` };
  }
}

/** Run `source` against `tests`: Python/JS in-browser, compiled languages via the server judge. */
export async function runCode(lang: string, source: string, tests: TestCase[]): Promise<RunResult> {
  const t = tests.length ? tests : [{ input: "" }];
  if (/python|py/i.test(lang)) return runPython(source, t);
  if (/javascript|js|node/i.test(lang)) return runJs(source, t);
  return runServer(lang, source, t);
}
