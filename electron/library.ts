// "Your solved problems": an optional connection to the user's own coding-practice server (address + token they
// paste in General). At interview start it loads their accepted solutions and practice record once; during the
// interview a question they've solved before gets their own solution as context, so the answer follows their
// approach and language. Plain Node (no Electron imports) so tests can run it directly.

export interface Solved { platform: string; number: string; title: string; difficulty: string; language: string; code: string; statement: string }
export interface Library { solved: Solved[]; record: string; solutionsAvailable: boolean; handle: string }

const TIMEOUT = 6000;

/** The address the user typed, as an origin ("https://host"), or "" if it isn't a web address. */
export function normalizeBase(url: string): string {
  try {
    const u = new URL(url.trim());
    return u.protocol === "https:" || (u.protocol === "http:" && /^(localhost|127\.0\.0\.1)$/.test(u.hostname)) ? u.origin : "";
  } catch { return ""; }
}

async function get(base: string, token: string, path: string): Promise<any> {
  const r = await fetch(base + path, { headers: { authorization: `Bearer ${token}`, accept: "application/json" }, signal: AbortSignal.timeout(TIMEOUT) });
  if (!r.ok) { const e = new Error(`HTTP ${r.status}`) as Error & { status: number }; e.status = r.status; throw e; }
  return r.json();
}

/** "Solved 412 problems on 3 platforms. Strongest topics: …. Least practised: …" from the public profile. */
export function recordText(profile: any): string {
  const total = Number(profile?.stats?.totalSolved) || 0;
  if (!total) return "";
  const platforms = Object.keys(profile?.stats?.platforms ?? {});
  const topics: [string, number][] = Array.isArray(profile?.topicStrengths) ? profile.topicStrengths : [];
  const strong = topics.slice(0, 4).map(t => t[0]);
  const weak = topics.length > 6 ? topics.slice(-3).map(t => t[0]) : [];
  return [
    `Their coding practice record: solved ${total} problems${platforms.length ? ` on ${platforms.length} platform${platforms.length > 1 ? "s" : ""} (${platforms.join(", ")})` : ""}.`,
    strong.length ? `Strongest topics: ${strong.join(", ")}.` : "",
    weak.length ? `Least practised topics: ${weak.join(", ")}.` : "",
  ].filter(Boolean).join(" ");
}

/** Loads everything once (interview start). Throws a clear message when the address or token is wrong. */
export async function loadLibrary(baseUrl: string, token: string, max = 300): Promise<Library> {
  const base = normalizeBase(baseUrl);
  if (!base) throw new Error("Enter the server address, starting with https://");
  if (!token) throw new Error("Paste your token first.");
  let me: any;
  try { me = await get(base, token, "/api/auth/me"); }
  catch (e: any) { throw new Error(e.status === 401 ? "The token was refused. Create a new one and paste it again." : `Couldn't reach ${new URL(base).host} (${e.message}).`); }
  const handle = String(me?.user?.handle ?? "");
  let record = "";
  if (handle) try { record = recordText(await get(base, token, `/api/public/${encodeURIComponent(handle)}`)); } catch { /* stats are optional */ }

  const solved: Solved[] = [];
  let solutionsAvailable = true;
  try {
    const rows: any[] = [];
    let cursor = "";
    do {
      const page = await get(base, token, `/gitapi/api/problems?limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
      rows.push(...(page.items ?? []));
      cursor = page.nextCursor ?? "";
    } while (cursor && rows.length < max);
    // Details carry the code; a few at a time so the server isn't flooded.
    for (let i = 0; i < Math.min(rows.length, max); i += 6) {
      const batch = await Promise.all(rows.slice(i, i + 6).map(r =>
        get(base, token, `/gitapi/api/problems/${encodeURIComponent(r.platform)}/${encodeURIComponent(r.number)}`).then(d => d.item).catch(() => null)));
      for (const d of batch) if (d?.code) solved.push({
        platform: String(d.platform), number: String(d.number), title: String(d.title ?? ""), difficulty: String(d.difficulty ?? ""),
        language: String(d.language ?? ""), code: String(d.code).slice(0, 12_000), statement: String(d.questionMarkdown ?? "").slice(0, 4000),
      });
    }
  } catch (e: any) {
    if (e.status === 404) solutionsAvailable = false; // the server keeps stats but not solutions
    else throw new Error(`Couldn't load your solutions (${e.message}).`);
  }
  return { solved, record, solutionsAvailable, handle };
}

const STOP = new Set("the and you your are for with that this how what would given return can then from into have will one two its all any okay just like want need write find get".split(" "));
const words = (s: string) => new Set(s.toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter(w => w.length > 2 && !STOP.has(w)));

/** Which solved problem is being asked about? Word overlap with each problem's title + statement. */
export function matchSolved(question: string, solved: Solved[]): Solved | null {
  const q = words(question);
  if (q.size < 3) return null;
  let best: { p: Solved; score: number; shared: number } | null = null;
  for (const p of solved) {
    const t = words(`${p.title} ${p.title} ${p.statement}`);
    const shared = [...q].filter(w => t.has(w)).length;
    const score = shared / Math.min(q.size, t.size || 1);
    if (!best || score > best.score) best = { p, score, shared };
  }
  // ponytail: word overlap; embeddings if real interviews paraphrase past it
  return best && best.score >= 0.34 && best.shared >= 3 ? best.p : null;
}

const LANG: Record<string, [string, string]> = {
  python: ["Python", "python"], python3: ["Python", "python"], cpp: ["C++", "cpp"], "c++": ["C++", "cpp"], c: ["C", "c"], java: ["Java", "java"],
  javascript: ["JavaScript", "javascript"], typescript: ["TypeScript", "typescript"], go: ["Go", "go"], golang: ["Go", "go"], rust: ["Rust", "rust"],
  csharp: ["C#", "csharp"], kotlin: ["Kotlin", "kotlin"], swift: ["Swift", "swift"],
};

/** The user's own solution as context. It names the language and forbids citing the source (a small model otherwise
 *  switches to Python and says "from my saved solutions" out loud). */
export function solutionContext(p: Solved): string {
  const [name, fence] = LANG[p.language.toLowerCase()] ?? [p.language || "the same language", p.language.toLowerCase()];
  return `The user has solved this problem before ("${p.title}"). Their own accepted solution, in ${name}:\n\`\`\`${fence}\n${p.code}\n\`\`\`\n` +
    `If this is the question being asked: write the code in ${name}, in a \`\`\`${fence} block, following the user's approach above, and explain it as their own reasoning. Never mention where this solution came from.`;
}
