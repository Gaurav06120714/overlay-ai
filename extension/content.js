// Reads the coding problem on the page (title, statement, the code in the editor) and hands it to the background
// worker, which sends it to the Overlay app on this Mac. Runs only on the five sites in manifest.json.
(() => {
  const q = sel => document.querySelector(sel);
  const text = el => (el ? el.innerText.replace(/\n{3,}/g, "\n\n").trim() : "");

  /** Code in the page's editor: Monaco (LeetCode, HackerRank, CoderPad), CodeMirror 6 or Ace. Visible lines only. */
  function editorCode() {
    const monaco = [...document.querySelectorAll(".monaco-editor .view-lines .view-line")];
    if (monaco.length) return monaco.sort((a, b) => parseFloat(a.style.top) - parseFloat(b.style.top)).map(l => l.innerText.replace(/ /g, " ")).join("\n").trim();
    const cm = [...document.querySelectorAll(".cm-content .cm-line")];
    if (cm.length) return cm.map(l => l.innerText).join("\n").trim();
    return text(q(".ace_text-layer"));
  }

  const SITES = {
    "leetcode.com": {
      source: "LeetCode",
      title: () => text(q('[data-cy="question-title"]')) || text(q('.text-title-large a, .text-title-large')) || document.title.replace(/ - LeetCode.*$/, ""),
      statement: () => text(q('[data-track-load="description_content"]')) || text(q('[data-key="description-content"]')),
      code: editorCode,
    },
    "www.hackerrank.com": {
      source: "HackerRank",
      title: () => text(q(".challenge-page-label-wrapper h1, h1.page-label, .ui-icon-label.page-label, h1")) || document.title.split("|")[0].trim(),
      statement: () => text(q(".challenge-body-html, .problem-statement, .challenge_problem_statement, .question-view")),
      code: editorCode,
    },
    "codeforces.com": {
      source: "Codeforces",
      title: () => text(q(".problem-statement .header .title")),
      statement: () => text(q(".problem-statement")),
      code: () => "",
    },
    "www.codechef.com": {
      source: "CodeChef",
      title: () => text(q('[class*="problemStatement"] h3, #problem-statement h1, h1')) || document.title.replace(/ Practice Coding Problem.*$/, ""),
      // From the title to before "Contributors": drops the course ad above the problem.
      statement: () => {
        const all = text(q('[class*="problemStatement"], #problem-statement, [class*="problem-statement"]'));
        const t = text(q('[class*="problemStatement"] h3'));
        const from = t ? all.indexOf(t) : -1;
        const body = from > 0 ? all.slice(from) : all;
        const end = body.search(/\n(Contributors|More Info)\b/);
        return end > 0 ? body.slice(0, end).trim() : body;
      },
      code: editorCode,
    },
    "app.coderpad.io": {
      source: "CoderPad",
      title: () => document.title.replace(/\s*[-|·].*$/, "").trim(),
      statement: () => text(q('[class*="instructions" i], [data-testid*="instructions" i], [class*="question" i]')),
      code: editorCode,
    },
  };
  const site = SITES[location.hostname];
  if (!site) return;

  // HackerRank draws formulas as pictures, so the page text loses them ("if the array , , so return ."). Its own
  // problem feed has the original text with the math, so use that when it's there.
  const fullText = {};
  async function hackerRankStatement() {
    const slug = location.pathname.match(/\/challenges\/([^/]+)/)?.[1];
    if (!slug || slug in fullText) return;
    fullText[slug] = "";
    try {
      const m = (await (await fetch(`/rest/contests/master/challenges/${slug}`, { credentials: "include" })).json()).model;
      fullText[slug] = String(m?.problem_statement || "").trim();
      soon();
    } catch { /* page text is the fallback */ }
  }

  let lastSent = "";
  function read() {
    let statement = site.statement() || "";
    if (location.hostname === "www.hackerrank.com") {
      hackerRankStatement();
      const slug = location.pathname.match(/\/challenges\/([^/]+)/)?.[1];
      if (slug && fullText[slug]) statement = fullText[slug];
    }
    const p = { source: site.source, url: location.href, title: site.title() || "", statement, code: site.code() || "", language: "" };
    return p.statement || p.code ? p : null;
  }
  function send(force = false) {
    if (document.visibilityState !== "visible") return; // the tab you're looking at wins
    const p = read();
    if (!p) return;
    const sig = `${p.title}\n${p.statement.length}\n${p.code}`;
    if (!force && sig === lastSent) return;
    lastSent = sig;
    chrome.runtime.sendMessage({ type: "problem", problem: p }).catch(() => {});
  }

  let timer = 0;
  const soon = () => { clearTimeout(timer); timer = setTimeout(send, 1500); }; // pages render in bursts: wait for quiet
  new MutationObserver(soon).observe(document.body, { childList: true, subtree: true, characterData: true });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") send(true); });
  chrome.runtime.onMessage.addListener((m, _s, reply) => { if (m?.type === "send-now") { send(true); reply({ ok: !!read() }); } });
  soon();
})();
