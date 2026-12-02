import axios from 'axios';
import { env } from '../config/env';
import logger from '../lib/logger';

/*
 * Server judge for compiled languages that can't run in the browser (C++, Java,
 * C, Go, …). Default provider is **Piston** (free, open-source, public API — no
 * self-hosting). Set JUDGE_PROVIDER=judge0 + JUDGE0_URL to use Judge0 instead.
 * Python/JavaScript keep running in-browser (lib/codeRunner.ts); this is the
 * fallback for everything else. Never throws to callers except "not configured".
 */

export interface JudgeCase { input?: string; expected?: string }
export type Verdict =
  | 'accepted' | 'wrong_answer' | 'time_limit_exceeded' | 'memory_limit_exceeded'
  | 'runtime_error' | 'compilation_error' | 'system_error';
export interface JudgeCaseResult {
  pass: boolean;
  input?: string;
  expected?: string;
  got: string;
  error?: string;
  verdict?: Verdict; // set by providers that report status (Judge0); best-effort elsewhere
  timeMs?: number;
  memoryKb?: number;
}
/** Per-problem execution limits (Judge0 enforces them; other providers ignore). */
export interface JudgeLimits { cpuTimeSec?: number; memoryKb?: number }

// ── Wandbox (default) — free open-source public API, no key/whitelist ──────
// Our language labels → Wandbox's language names (as in its /list.json).
const WANDBOX_LANGUAGE: Record<string, string> = {
  'c++': 'C++', cpp: 'C++', c: 'C', java: 'Java', python: 'Python', python3: 'Python',
  javascript: 'JavaScript', js: 'JavaScript', node: 'JavaScript', go: 'Go', rust: 'Rust', 'c#': 'C#', csharp: 'C#',
};
// Known-good stable compilers (checked 2026-12-02), used when the live list can't be fetched.
// The old hard-coded "-head" ids broke: openjdk-head / nodejs-head / go-head / rust-head / mono-head were
// removed from Wandbox and cpython-head fails to start, so Java/Python/JS all errored while C++ worked.
const WANDBOX_FALLBACK: Record<string, string> = {
  'C++': 'gcc-13.2.0', C: 'gcc-13.2.0-c', Java: 'openjdk-jdk-22+36', Python: 'cpython-3.12.16',
  JavaScript: 'nodejs-20.17.0', Go: 'go-1.23.12', Rust: 'rust-1.93.1', 'C#': 'mono-6.12.0.199',
};
let wandboxPick: { at: number; byLanguage: Record<string, string> } | null = null;

/** Newest stable (non "-head") compiler per language from Wandbox's live list, cached 6 h. */
async function wandboxCompiler(base: string, lang: string): Promise<string> {
  const language = WANDBOX_LANGUAGE[lang.toLowerCase()] || 'C++';
  if (!wandboxPick || Date.now() - wandboxPick.at > 6 * 3600_000) {
    try {
      const res = await axios.get(`${base}/list.json`, { timeout: 10000 });
      const byLanguage: Record<string, string> = {};
      // Wandbox lists each language's compilers newest first: take the first stable one.
      for (const c of (res.data || []) as { name: string; language: string }[]) {
        if (byLanguage[c.language] || /head/.test(c.name) || /^cpython-2|^pypy/.test(c.name) || /^dotnetcore/.test(c.name)) continue;
        byLanguage[c.language] = c.name;
      }
      wandboxPick = { at: Date.now(), byLanguage };
    } catch (err) {
      logger.warn({ err }, 'Wandbox compiler list unavailable; using the fallback compilers');
      wandboxPick = { at: Date.now() - 5.5 * 3600_000, byLanguage: {} }; // retry the list in ~30 min
    }
  }
  return wandboxPick.byLanguage[language] || WANDBOX_FALLBACK[language];
}

/** Wandbox saves Java as prog.java, and a `public class Main` must live in Main.java: drop `public` from
 *  top-level types so any class name compiles (the JVM still finds the class with main). */
export function wandboxSource(lang: string, source: string): string {
  if (WANDBOX_LANGUAGE[lang.toLowerCase()] !== 'Java') return source;
  return source.replace(/^(\s*)public\s+((?:final\s+|abstract\s+|sealed\s+)*)(class|interface|enum|record)\b/gm, '$1$2$3');
}

async function runWandbox(lang: string, source: string, tests: JudgeCase[]): Promise<{ cases: JudgeCaseResult[] }> {
  const base = env.WANDBOX_URL.replace(/\/+$/, '');
  const compiler = await wandboxCompiler(base, lang);
  const code = wandboxSource(lang, source);
  const cases: JudgeCaseResult[] = [];
  // Wandbox is free and rate-limits bursts (HTTP 429): wait and try again, a little longer each time.
  const post = async (stdin: string) => {
    for (let attempt = 0; ; attempt++) {
      try {
        // 60 s: a busy Wandbox can take ~30-50 s to compile Go or Rust (measured 2026-12-02).
        return await axios.post(`${base}/compile.json`, { code, compiler, stdin }, { headers: { 'Content-Type': 'application/json' }, timeout: 60000 });
      } catch (err) {
        const status = (err as { response?: { status?: number } }).response?.status;
        if (status !== 429 || attempt >= 2) {
          if (status === 429) throw new Error('The online compiler is busy right now. Try again in a few seconds.');
          throw err;
        }
        await new Promise(r => setTimeout(r, 2000 * (attempt + 1)));
      }
    }
  };
  for (const t of tests.length ? tests : [{}]) {
    try {
      const res = await post(t.input || '');
      const d = res.data as { status?: string; program_output?: string; program_error?: string; compiler_error?: string };
      const compileErr = String(d.compiler_error || '').trim();
      const got = String(d.program_output || '').replace(/\s+$/, '');
      const error = compileErr || String(d.program_error || '').trim() || undefined;
      const pass = t.expected == null ? !compileErr && d.status === '0' : got === String(t.expected).trim();
      cases.push({ pass, input: t.input, expected: t.expected, got, error: pass ? undefined : error });
    } catch (err) {
      cases.push({ pass: false, input: t.input, expected: t.expected, got: '', error: err instanceof Error ? err.message : 'Judge request failed' });
    }
  }
  return { cases };
}

// ── Piston (default) ──────────────────────────────────────────────────────
// Map our language labels → Piston language names.
const PISTON_LANG: Record<string, string> = {
  'c++': 'c++', cpp: 'c++', c: 'c', java: 'java', python: 'python', python3: 'python',
  javascript: 'javascript', js: 'javascript', node: 'javascript', go: 'go', rust: 'rust', 'c#': 'csharp', csharp: 'csharp',
};

let runtimeCache: Record<string, string> | null = null; // language/alias → latest version

async function pistonRuntimes(base: string): Promise<Record<string, string>> {
  if (runtimeCache) return runtimeCache;
  const res = await axios.get(`${base}/runtimes`, { timeout: 10000 });
  const map: Record<string, string> = {};
  for (const r of (res.data || []) as { language: string; version: string; aliases?: string[] }[]) {
    for (const key of [r.language, ...(r.aliases || [])]) {
      if (!map[key] || r.version > map[key]) map[key] = r.version; // keep highest version
    }
  }
  runtimeCache = map;
  return map;
}

async function runPiston(lang: string, source: string, tests: JudgeCase[]): Promise<{ cases: JudgeCaseResult[] }> {
  const base = env.PISTON_URL.replace(/\/+$/, '');
  const language = PISTON_LANG[lang.toLowerCase()] || lang.toLowerCase();
  const runtimes = await pistonRuntimes(base);
  const version = runtimes[language] || '*';

  const cases: JudgeCaseResult[] = [];
  for (const t of tests.length ? tests : [{}]) {
    try {
      const res = await axios.post(
        `${base}/execute`,
        { language, version, files: [{ content: source }], stdin: t.input || '' },
        { headers: { 'Content-Type': 'application/json' }, timeout: 25000 },
      );
      const d = res.data as { run?: { stdout?: string; stderr?: string; code?: number }; compile?: { stderr?: string }; message?: string };
      const compileErr = String(d.compile?.stderr || '').trim();
      const got = String(d.run?.stdout || '').replace(/\s+$/, '');
      const error = compileErr || String(d.run?.stderr || '').trim() || d.message || undefined;
      const pass = t.expected == null ? !compileErr && d.run?.code === 0 : got === String(t.expected).trim();
      cases.push({ pass, input: t.input, expected: t.expected, got, error: pass ? undefined : error });
    } catch (err) {
      const msg = axios.isAxiosError(err) && err.response?.status === 429
        ? 'Judge rate-limited — try again in a moment.'
        : err instanceof Error ? err.message : 'Judge request failed';
      cases.push({ pass: false, input: t.input, expected: t.expected, got: '', error: msg });
    }
  }
  return { cases };
}

// ── Judge0 (optional) ─────────────────────────────────────────────────────
const JUDGE0_LANG: Record<string, number> = {
  'c++': 54, cpp: 54, c: 50, java: 62, python: 71, python3: 71, javascript: 63, js: 63, go: 60, rust: 73, 'c#': 51,
};

// Judge0 status.id → our verdict. (5=TLE, 6=Compile, 7–12=runtime signals, 13/14=internal.)
function judge0Verdict(statusId: number | undefined, memoryKb: number, memoryLimitKb?: number): Verdict {
  switch (statusId) {
    case 3: return 'accepted';
    case 4: return 'wrong_answer';
    case 5: return 'time_limit_exceeded';
    case 6: return 'compilation_error';
    case 7: case 8: case 9: case 10: case 11: case 12:
      // Judge0 has no dedicated MLE — a kill at/above the memory cap is treated as MLE.
      if (memoryLimitKb && memoryKb >= memoryLimitKb * 0.98) return 'memory_limit_exceeded';
      return 'runtime_error';
    default: return 'system_error';
  }
}

async function runJudge0(lang: string, source: string, tests: JudgeCase[], limits?: JudgeLimits): Promise<{ cases: JudgeCaseResult[] }> {
  const base = env.JUDGE0_URL!.replace(/\/+$/, '');
  const language_id = JUDGE0_LANG[lang.toLowerCase()] ?? 71;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (env.JUDGE0_KEY) headers['X-RapidAPI-Key'] = env.JUDGE0_KEY;

  const cases: JudgeCaseResult[] = [];
  for (const t of tests.length ? tests : [{}]) {
    try {
      const res = await axios.post(
        `${base}/submissions?base64_encoded=false&wait=true`,
        {
          source_code: source,
          language_id,
          stdin: t.input || '',
          expected_output: t.expected ?? undefined,
          ...(limits?.cpuTimeSec ? { cpu_time_limit: limits.cpuTimeSec, wall_time_limit: limits.cpuTimeSec * 2 } : {}),
          ...(limits?.memoryKb ? { memory_limit: limits.memoryKb } : {}),
        },
        { headers, timeout: 25000 },
      );
      const d = (res.data || {}) as { stdout?: string; stderr?: string; compile_output?: string; status?: { id?: number }; time?: string; memory?: number };
      const got = String(d.stdout || '').replace(/\s+$/, '');
      const error = String(d.compile_output || d.stderr || '').trim() || undefined;
      const memoryKb = Number(d.memory) || 0;
      const verdict = judge0Verdict(d.status?.id, memoryKb, limits?.memoryKb);
      // With expected_output, Judge0 decides accepted(3)/wrong(4). Without it, "ran cleanly" = pass.
      const pass = t.expected == null ? verdict === 'accepted' || (!error && got !== '') : verdict === 'accepted';
      cases.push({
        pass, input: t.input, expected: t.expected, got, error: pass ? undefined : error,
        verdict, timeMs: d.time ? Math.round(parseFloat(d.time) * 1000) : undefined, memoryKb: memoryKb || undefined,
      });
    } catch (err) {
      cases.push({ pass: false, input: t.input, expected: t.expected, got: '', error: err instanceof Error ? err.message : 'Judge request failed', verdict: 'system_error' });
    }
  }
  return { cases };
}

export class JudgeService {
  /** Available out of the box with Wandbox/Piston public defaults; Judge0 needs JUDGE0_URL. */
  static configured(): boolean {
    if (env.JUDGE_PROVIDER === 'judge0') return !!env.JUDGE0_URL;
    if (env.JUDGE_PROVIDER === 'piston') return !!env.PISTON_URL;
    return !!env.WANDBOX_URL;
  }

  static async run(lang: string, source: string, tests: JudgeCase[], limits?: JudgeLimits): Promise<{ cases: JudgeCaseResult[] }> {
    logger.debug({ lang, provider: env.JUDGE_PROVIDER }, 'Server judge run');
    if (env.JUDGE_PROVIDER === 'judge0') {
      if (!env.JUDGE0_URL) throw new Error('Server judge (Judge0) not configured');
      return runJudge0(lang, source, tests, limits);
    }
    if (env.JUDGE_PROVIDER === 'piston') return runPiston(lang, source, tests);
    return runWandbox(lang, source, tests);
  }
}
