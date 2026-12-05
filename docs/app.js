// Overlay on the web: resume-based mock interviews, coding practice and a roadmap. The AI is Overlay cloud, free for
// signed-in people. The profile and progress live in this browser's localStorage (per Google account when signed in).
(() => {
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const ls = {
    get: (k, d) => { try { const v = JSON.parse(localStorage.getItem(k) || "null"); return v ?? d; } catch { return d; } },
    set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  };
  const who = () => ls.get("overlay.account", null)?.sub || "guest";
  const DATA = () => `overlay.web.${who()}`;
  let D = ls.get(DATA(), {});
  const save = () => ls.set(DATA(), D);
  D.profile ??= { role: "", company: "", level: "intermediate", lang: "Python", resume: "" };
  D.interviews ??= []; D.coding ??= []; D.plan ??= null; D.planDone ??= {};

  // ---------------- tiny Markdown (escaped first) ----------------
  function md(src) {
    const out = []; let list = null, code = null;
    const inline = t => esc(t).replace(/`([^`]+)`/g, "<code>$1</code>").replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>").replace(/(^|\s)\*([^*]+)\*(?=\s|[.,;:!?)]|$)/g, "$1<i>$2</i>");
    for (const line of String(src).split("\n")) {
      if (/^```/.test(line)) { if (code) { out.push(`<pre><code>${esc(code.join("\n"))}</code></pre>`); code = null; } else { if (list) { out.push(`<ul>${list}</ul>`); list = null; } code = []; } continue; }
      if (code) { code.push(line); continue; }
      const li = line.match(/^\s*(?:[-*]|\d+\.)\s+(.*)/);
      if (li) { list = (list || "") + `<li>${inline(li[1])}</li>`; continue; }
      if (list) { out.push(`<ul>${list}</ul>`); list = null; }
      const h = line.match(/^#{1,4}\s+(.*)/);
      if (h) out.push(`<h3>${inline(h[1])}</h3>`); else if (line.trim()) out.push(`<p>${inline(line)}</p>`);
    }
    if (list) out.push(`<ul>${list}</ul>`); if (code) out.push(`<pre><code>${esc(code.join("\n"))}</code></pre>`);
    return out.join("");
  }

  // ---------------- Overlay cloud: free AI for signed-in people, no key (the server's free AI chain) ----------------
  const signedIn = () => !!ls.get("overlay.account", null)?.server;
  const cookie = n => decodeURIComponent((document.cookie.match(new RegExp(`(?:^|; )${n}=([^;]*)`)) || [])[1] || "");
  /** POST to our own server with the session cookie and the CSRF header it asks for. One retry after a token refresh. */
  async function post(path, body, retried = false) {
    if (!cookie("csrf-token")) await fetch("/api/csrf-token", { credentials: "include" }).catch(() => {});
    const r = await fetch(path, { method: "POST", credentials: "include", headers: { "content-type": "application/json", "x-csrf-token": cookie("csrf-token"), "x-overlay-client": "web" }, body: JSON.stringify(body) });
    if (r.status === 401 && !retried) { await fetch("/api/auth/refresh", { method: "POST", credentials: "include" }).catch(() => {}); return post(path, body, true); }
    return r;
  }
  async function cloud(prompt, { system = "", json = false, onText } = {}) {
    const messages = [...(system || json ? [{ role: "system", content: `${system}${json ? "\nReply with one JSON object only, no code fences and no other text." : ""}` }] : []), { role: "user", content: prompt }];
    // JSON replies (problems, roadmaps) are long and useless when cut off, so they get the server's full allowance.
    const r = await post("/api/ai/v1/chat/completions", { messages, stream: !!onText, max_tokens: json ? 4000 : 2500 });
    if (!r.ok) {
      let msg = ""; try { msg = (await r.json()).error?.message || ""; } catch {}
      throw new Error(r.status === 429 ? "You've reached the free limit for now (20 a minute, 400 a day). Wait a little and try again." : r.status === 401 ? "Sign in again at the top to use the free AI." : msg || `Overlay cloud error ${r.status}`);
    }
    if (!onText) return (await r.json()).choices?.[0]?.message?.content || "";
    const reader = r.body.getReader(), dec = new TextDecoder(); let buf = "", all = "";
    for (;;) {
      const { value, done } = await reader.read(); if (done) break;
      buf += dec.decode(value, { stream: true });
      let i; while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
        if (!line.startsWith("data:") || line === "data: [DONE]") continue;
        try { const t = JSON.parse(line.slice(5)).choices?.[0]?.delta?.content || ""; if (t) { all += t; onText(all); } } catch {}
      }
    }
    return all;
  }

  /** One request to Overlay cloud. onText streams the answer as it's written. json:true asks for JSON back. */
  async function ai(prompt, opts = {}) {
    if (!signedIn()) throw new Error("Sign in with Google at the top to use the free AI. Nothing else to set up.");
    return cloud(prompt, opts);
  }
  /** The AI's JSON, or null when it isn't readable (e.g. cut off), so callers show their own "try again". */
  const parseJSON = t => { try { return JSON.parse(t); } catch { try { const m = t.match(/\{[\s\S]*\}/); return m ? JSON.parse(m[0]) : null; } catch { return null; } } };
  const RESUME_MAX = 12000;
  const ctx = () => {
    const p = D.profile;
    return [`Target role: ${p.role || "software engineer"}${p.company ? ` at ${p.company}` : ""}.`, `Level: ${p.level}. Preferred language: ${p.lang}.`,
      p.resume ? `Candidate's resume:\n${p.resume.slice(0, RESUME_MAX)}` : "No resume given.",
      p.jd ? `Job description (ask about what it looks for):\n${p.jd.slice(0, 6000)}` : ""].filter(Boolean).join("\n");
  };

  // ---------------- status + tabs ----------------
  function status() {
    const acct = ls.get("overlay.account", null);
    $("gate").hidden = signedIn();
    $("status").innerHTML = [
      acct?.server ? `<span class="chip ok">Signed in as ${esc(acct.name || acct.email)} · free AI on</span>` : `<span class="chip warn">Not signed in</span>`,
      D.profile.resume ? `<span class="chip ok">Resume: ${D.profile.resume.split(/\s+/).length} words</span>` : `<span class="chip warn">No resume yet</span>`,
      D.profile.jd ? `<span class="chip ok">Job description added</span>` : "",
    ].join("");
  }
  function tab(name) {
    document.querySelectorAll("[role=tab]").forEach(b => b.setAttribute("aria-selected", String(b.dataset.tab === name)));
    document.querySelectorAll(".pane").forEach(p => (p.hidden = p.id !== `pane-${name}`));
    history.replaceState(null, "", `#${name}`);
  }
  document.querySelectorAll("[role=tab]").forEach(b => (b.onclick = () => tab(b.dataset.tab)));

  // ---------------- profile ----------------
  function loadProfile() {
    const p = D.profile;
    $("role").value = p.role; $("company").value = p.company; $("level").value = p.level; $("lang").value = p.lang; $("resume").value = p.resume; $("jd").value = p.jd || "";
    $("resumeInfo").textContent = p.resume ? `${p.resume.split(/\s+/).length} words saved.` : "";
  }
  $("saveProfile").onclick = () => {
    D.profile = { role: $("role").value.trim(), company: $("company").value.trim(), level: $("level").value, lang: $("lang").value, resume: $("resume").value.trim(), jd: $("jd").value.trim() };
    save(); status(); $("profileState").textContent = "Saved."; setTimeout(() => ($("profileState").textContent = ""), 2000);
  };
  $("resumeFile").onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    $("resumeInfo").textContent = "Reading…";
    try {
      let text = "";
      if (/\.pdf$/i.test(f.name)) {
        if (!window.pdfjsLib) await new Promise((res, rej) => { const s = document.createElement("script"); s.src = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js"; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
        pdfjsLib.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
        const pdf = await pdfjsLib.getDocument({ data: await f.arrayBuffer() }).promise;
        for (let i = 1; i <= pdf.numPages; i++) text += (await (await pdf.getPage(i)).getTextContent()).items.map(t => t.str + (t.hasEOL ? "\n" : " ")).join("") + "\n";
      } else text = await f.text();
      text = text.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
      $("resume").value = text;
      $("resumeInfo").textContent = `${f.name}: ${text.split(/\s+/).length} words read. Check it, then Save profile.`;
    } catch { $("resumeInfo").textContent = "Couldn't read that file. Paste the text instead."; }
  };

  // ---------------- mock interview ----------------
  const FOCUS = {
    general: "Ask about their background, a project from the resume, or motivation for the role.",
    behavioral: "Ask a behavioral question (teamwork, conflict, failure, leadership, deadlines) they should answer with a STAR story.",
    technical: "Ask a technical concepts question for the role (CS fundamentals, systems, the tools on their resume).",
    coding: "Ask them to explain how they'd solve a coding problem (data structures and algorithms), out loud, without writing code.",
    system_design: "Ask a system design question sized to their level (a URL shortener, a chat app, a rate limiter, a news feed), or a scaling follow-up on a system from their resume.",
    hr: "Ask an HR-round question: why this company and role, strengths and weaknesses, salary expectations, notice period, relocation, or a gap or switch in their resume.",
  };
  let current = null;
  let own = []; // your own questions, asked before the AI's
  const showQ = q => { $("question").textContent = q; if ($("speakQ").checked && "speechSynthesis" in window) speechSynthesis.speak(new SpeechSynthesisUtterance(q)); };
  const freshRound = () => { $("ivState").textContent = ""; $("feedback").innerHTML = ""; $("hintBox").hidden = true; $("ivRetry").hidden = true; $("qBox").hidden = false; $("answer").value = ""; };
  $("nextQ").onclick = async () => {
    const type = $("ivType").value;
    freshRound();
    if (own.length) {
      current = { q: own.shift(), type, t0: Date.now() };
      $("ivState").textContent = own.length ? `Your question · ${own.length} more after this` : "Your last question; then the AI asks.";
      return showQ(current.q);
    }
    $("nextQ").disabled = true; $("question").textContent = "Thinking of a question…";
    try {
      const asked = D.interviews.slice(-12).map(x => `- ${x.q}`).join("\n") || "(none)";
      const q = (await ai(`${ctx()}\n\nQuestions already asked (don't repeat):\n${asked}\n\nAsk the next question.`, {
        system: `You are a friendly but rigorous interviewer. ${FOCUS[type]} Tailor it to the candidate's resume and target role. Ask exactly one question in one or two sentences. Reply with the question only.`,
      })).trim().replace(/^"|"$/g, "");
      current = { q, type, t0: Date.now() };
      showQ(q);
    } catch (e) { $("question").innerHTML = `<span class="err">${esc(e.message)}</span>`; }
    $("nextQ").disabled = false;
  };
  // Stuck: what a strong answer covers, without writing it for them.
  $("ivHint").onclick = async () => {
    if (!current) return;
    $("ivHint").disabled = true; $("hintBox").hidden = false; $("hintBox").innerHTML = `<p class="muted">Thinking of a hint…</p>`;
    try {
      await ai(`${ctx()}\n\nQuestion: ${current.q}`, {
        system: "You are an interview coach. The candidate is stuck. Give a hint, not the answer: 3 short bullet points on what a strong answer covers and in what order, which experience from their resume to use for a story question, or the key idea (no code) for a technical one. Only facts from the resume. Under 70 words.",
        onText: t => ($("hintBox").innerHTML = md(t)),
      });
    } catch (e) { $("hintBox").innerHTML = `<span class="err">${esc(e.message)}</span>`; }
    $("ivHint").disabled = false;
  };
  // Same question again after the feedback, to see the new score.
  $("ivRetry").onclick = () => { if (!current) return; current = { ...current, t0: Date.now() }; freshRound(); showQ(current.q); $("answer").focus(); };
  $("ownStart").onclick = () => {
    own = $("ownQuestions").value.split("\n").map(l => l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim()).filter(l => l.length > 3);
    if (!own.length) { $("ownState").textContent = "Paste at least one question."; return; }
    $("ownBox").open = false; $("nextQ").click();
  };
  $("grade").onclick = async () => {
    if (!current) return;
    const a = $("answer").value.trim();
    if (!a) { $("ivState").textContent = "Answer first (type or speak)."; return; }
    $("grade").disabled = true; $("ivState").textContent = "Grading against the rubric…"; $("feedback").innerHTML = "";
    try {
      // The shared evaluator (/evaluate.js, also used by the Mac app): a rubric for this type, scored in parts.
      const p = Evaluate.evalPrompt({ type: current.type, question: current.q, answer: a, context: ctx() });
      let ev = null;
      for (let attempt = 0; attempt < 2 && !ev; attempt++) {
        const text = await ai(p.user, { system: p.system, json: true });
        try { ev = Evaluate.parseEvaluation(text, current.type, a); } catch (e) { if (attempt) throw e; }
      }
      $("feedback").innerHTML = md(Evaluate.evaluationMarkdown(ev));
      D.interviews.push({ q: current.q, type: current.type, score: ev.overall, at: Date.now(), secs: Math.min(3600, Math.round((Date.now() - (current.t0 || Date.now())) / 1000)) });
      save(); history_(); syncInterviews(); $("ivState").textContent = ""; $("ivRetry").hidden = false;
    } catch (e) { $("ivState").innerHTML = `<span class="err">${esc(e.message)}</span>`; }
    $("grade").disabled = false;
  };
  // Signed in: graded answers also go to the account's Interviews page, one "run" per day and question type
  // (only what's new or changed is sent). Scores and questions only; answers stay in this browser.
  const MODE = { general: "general", behavioral: "behavioral", technical: "general", coding: "coding", system_design: "system_design", hr: "hr" };
  const TITLE = { general: "Web practice", behavioral: "Web practice · Behavioral", technical: "Web practice · Technical", coding: "Web practice · Coding approach", system_design: "Web practice · System design", hr: "Web practice · HR round" };
  const day = t => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
  async function syncInterviews() {
    if (!signedIn()) return;
    const groups = {};
    for (const x of D.interviews) (groups[`w:${day(x.at)}:${x.type || "general"}`] ??= []).push(x);
    const sent = ls.get(`${DATA()}.synced`, {});
    const items = Object.entries(groups).map(([clientId, xs]) => {
      const scored = xs.filter(x => x.score != null);
      const type = xs[0].type || "general";
      return {
        clientId, kind: "practice", title: TITLE[type] || "Web practice", mode: MODE[type] || "general", startedAt: xs[0].at, questions: xs.length,
        durationSec: xs.reduce((t, x) => t + (x.secs || 0), 0) || null,
        avgScore: scored.length ? Math.round((scored.reduce((t, x) => t + x.score, 0) / scored.length) * 10) / 10 : null,
        rounds: xs.slice(-200).map(x => ({ question: String(x.q).slice(0, 400), score: x.score, seconds: x.secs || 0 })),
      };
    }).filter(i => sent[i.clientId] !== JSON.stringify(i).length + ":" + i.questions + ":" + i.avgScore);
    for (let i = 0; i < items.length; i += 50) {
      const batch = items.slice(i, i + 50);
      try {
        const r = await post("/api/interviews/sync", { items: batch });
        if (!r.ok) return;
        for (const it of batch) sent[it.clientId] = JSON.stringify(it).length + ":" + it.questions + ":" + it.avgScore;
        ls.set(`${DATA()}.synced`, sent);
      } catch { return; } // offline: tries again after the next answer or visit
    }
  }

  const TYPE_NAME = { general: "General", behavioral: "Behavioral", technical: "Technical", coding: "Coding approach", system_design: "System design", hr: "HR round" };
  /** Days in a row with a graded answer, up to today (or yesterday, so the streak holds until tonight). */
  function streak() {
    const days = new Set(D.interviews.filter(x => x.score != null).map(x => day(x.at)));
    const d = new Date(); if (!days.has(day(d))) d.setDate(d.getDate() - 1);
    let n = 0; while (days.has(day(d))) { n++; d.setDate(d.getDate() - 1); }
    return n;
  }
  function summary() {
    const scored = D.interviews.filter(x => x.score != null);
    if (!scored.length) { $("ivSum").innerHTML = ""; return; }
    const mean = a => a.reduce((s, x) => s + x, 0) / a.length;
    const types = Object.keys(TYPE_NAME).map(t => ({ t, s: scored.filter(x => (x.type || "general") === t).map(x => x.score) })).filter(x => x.s.length);
    const weakest = types.length > 1 ? types.reduce((a, b) => (mean(b.s) < mean(a.s) ? b : a)).t : null;
    const n = streak();
    $("ivSum").innerHTML = `<div class="sum"><span class="chip2 static"><b>${n} 🔥</b>day streak</span>` +
      types.map(x => `<button class="chip2" data-type="${x.t}" title="Practise ${TYPE_NAME[x.t]}"><b>${mean(x.s).toFixed(1)}</b>${TYPE_NAME[x.t]} · ${x.s.length}${x.t === weakest ? " · weakest" : ""}</button>`).join("") + `</div>` +
      (types.length ? `<p class="muted">Average score by type. Click one to practise it.</p>` : "");
    $("ivSum").querySelectorAll("[data-type]").forEach(b => (b.onclick = () => { $("ivType").value = b.dataset.type; $("nextQ").click(); $("qBox").scrollIntoView({ block: "center", behavior: "smooth" }); }));
  }
  function history_() {
    summary();
    const h = D.interviews.slice().reverse();
    const scored = D.interviews.filter(x => x.score != null);
    const avg = scored.length ? (scored.reduce((s, x) => s + x.score, 0) / scored.length).toFixed(1) : "–";
    $("ivHist").innerHTML = h.length ? `<p class="muted">${h.length} answer${h.length > 1 ? "s" : ""} · average ${avg}/10</p>` + h.slice(0, 20).map(x => `<div><b>${x.score ?? "–"}/10</b><span>${esc(x.q)}</span></div>`).join("") : `<p class="muted">Nothing yet.</p>`;
  }
  // Answer out loud: the browser's speech recognition (Chrome, Edge; not every browser has it).
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  let rec = null;
  $("speak").onclick = () => {
    if (!SR) { $("ivState").textContent = "This browser can't take spoken answers: type instead (or use Chrome)."; return; }
    if (rec) { rec.stop(); return; }
    rec = new SR(); rec.lang = "en-US"; rec.continuous = true; rec.interimResults = true;
    const base = $("answer").value ? $("answer").value + " " : "";
    rec.onresult = e => { $("answer").value = base + [...e.results].map(r => r[0].transcript).join(" "); };
    rec.onend = () => { rec = null; $("speak").textContent = "🎙 Speak"; $("speak").classList.remove("rec"); };
    rec.onerror = e => { $("ivState").textContent = e.error === "not-allowed" ? "Allow the microphone to answer out loud." : `Speech: ${e.error}`; };
    rec.start(); $("speak").textContent = "■ Stop"; $("speak").classList.add("rec");
  };

  // ---------------- coding practice ----------------
  let prob = null;
  const LANG_KEY = { Python: "python", JavaScript: "javascript", Java: "java", "C++": "cpp" };
  $("newProblem").onclick = async () => {
    $("newProblem").disabled = true; $("cState").textContent = "Writing a problem…"; $("reviewOut").innerHTML = "";
    try {
      const done = D.coding.slice(-15).map(x => x.title).join(", ") || "none";
      const lk = LANG_KEY[D.profile.lang] || "python";
      const note = { java: " It uses class Main.", javascript: " It reads all of stdin with require('fs').readFileSync(0,'utf8')." }[lk] || "";
      // Only the starter for the chosen language: four of them made the reply long enough to be cut off.
      const ask = () => ai(`${ctx()}\n\nDifficulty: ${$("diff").value}. Topic: ${$("topic").value.trim() || "pick one that fits their level and the role"}. Already practised (don't repeat): ${done}.`, {
        json: true,
        system: `You write coding interview problems. Return JSON only: {"title":"…","topic":"…","difficulty":"Easy|Medium|Hard","statement":"Markdown problem statement with constraints","inputFormat":"how stdin is laid out","outputFormat":"what to print","examples":[{"input":"exact stdin text","output":"exact expected stdout"}],"starter":"${D.profile.lang} code"}. Give 3 short examples whose outputs are definitely correct. The starter is ${D.profile.lang}: it reads stdin, calls a solve function left for the candidate, and prints the result.${note} Keep the statement under 250 words.`,
      });
      const ok = p => p?.statement && p.examples?.length;
      let p = parseJSON(await ask());
      if (!ok(p)) p = parseJSON(await ask()); // one more try: a cut-off or malformed reply is usually a one-off
      if (!ok(p)) throw new Error("The AI sent an incomplete problem. Try again.");
      prob = p;
      $("problem").innerHTML = `<h3>${esc(p.title)} · ${esc(p.difficulty)} · ${esc(p.topic)}</h3>` + md(p.statement) +
        (p.inputFormat ? `<p><b>Input:</b> ${esc(p.inputFormat)}</p>` : "") + (p.outputFormat ? `<p><b>Output:</b> ${esc(p.outputFormat)}</p>` : "") +
        p.examples.map((e, i) => `<p><b>Example ${i + 1}</b></p><pre><code>Input:\n${esc(e.input)}\nOutput:\n${esc(e.output)}</code></pre>`).join("");
      $("code").value = typeof p.starter === "string" ? p.starter : p.starter?.[lk] || ""; $("codeLang").textContent = D.profile.lang;
      $("codeArea").hidden = false; $("console").textContent = lk === "python" || lk === "javascript" ? "Press Run examples." : `${D.profile.lang} can't run in the browser: use Review my code to check it.`;
      $("run").disabled = !(lk === "python" || lk === "javascript");
      D.coding.push({ title: p.title, topic: p.topic, difficulty: p.difficulty, at: Date.now(), passed: null }); save();
      $("cState").textContent = "";
    } catch (e) { $("cState").innerHTML = `<span class="err">${esc(e.message)}</span>`; }
    $("newProblem").disabled = false;
  };
  $("code").addEventListener("keydown", e => {
    if (e.key !== "Tab") return;
    e.preventDefault(); const t = e.target, s = t.selectionStart;
    t.value = t.value.slice(0, s) + "    " + t.value.slice(t.selectionEnd); t.selectionStart = t.selectionEnd = s + 4;
  });

  let pyodide = null;
  async function runPython(code, stdin) {
    if (!pyodide) {
      $("console").textContent = "Loading Python (first run takes a few seconds)…";
      await new Promise((res, rej) => { const s = document.createElement("script"); s.src = "https://cdn.jsdelivr.net/pyodide/v0.26.4/full/pyodide.js"; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
      pyodide = await loadPyodide();
    }
    let out = "";
    pyodide.setStdout({ batched: s => (out += s + "\n") });
    pyodide.setStderr({ batched: s => (out += s + "\n") });
    pyodide.globals.set("__stdin", stdin);
    try { await pyodide.runPythonAsync(`import sys, io\nsys.stdin = io.StringIO(__stdin)\n` + code); return { out }; }
    catch (e) { return { out, err: String(e.message || e).split("\n").slice(-4).join("\n") }; }
  }
  function runJS(code, stdin) {
    return new Promise(resolve => {
      const src = `let __o="";const console={log:(...a)=>{__o+=a.map(x=>typeof x==="string"?x:JSON.stringify(x)).join(" ")+"\\n"}};
        const require=m=>{if(m!=="fs")throw new Error("Only fs is available");return{readFileSync:()=>${JSON.stringify(stdin)}}};
        onmessage=()=>{try{(new Function("console","require",${JSON.stringify(code)}))(console,require);postMessage({out:__o})}catch(e){postMessage({out:__o,err:String(e)})}}`;
      const w = new Worker(URL.createObjectURL(new Blob([src], { type: "text/javascript" })));
      const timer = setTimeout(() => { w.terminate(); resolve({ out: "", err: "Time limit: over 5 seconds (an endless loop?)" }); }, 5000);
      w.onmessage = e => { clearTimeout(timer); w.terminate(); resolve(e.data); };
      w.postMessage(0);
    });
  }
  $("run").onclick = async () => {
    if (!prob) return;
    $("run").disabled = true;
    const lk = LANG_KEY[D.profile.lang]; const lines = []; let passed = 0;
    for (const [i, ex] of prob.examples.entries()) {
      const r = lk === "python" ? await runPython($("code").value, ex.input) : await runJS($("code").value, ex.input);
      const got = (r.out || "").trim(), ok = !r.err && got === String(ex.output).trim();
      if (ok) passed++;
      lines.push(`<span class="${ok ? "pass" : "fail"}">${ok ? "✔" : "✖"} Example ${i + 1}</span>\n  expected: ${esc(ex.output)}\n  got:      ${esc(got || "(nothing)")}${r.err ? `\n  error:    ${esc(r.err)}` : ""}`);
    }
    $("console").innerHTML = `${passed}/${prob.examples.length} examples passed\n\n` + lines.join("\n\n");
    const last = D.coding[D.coding.length - 1]; if (last && last.title === prob.title) { last.passed = passed === prob.examples.length; save(); }
    $("run").disabled = false;
  };
  $("hint").onclick = async () => {
    if (!prob) return;
    $("reviewOut").innerHTML = "<p class='muted'>Thinking of a hint…</p>";
    try { await ai(`Problem:\n${prob.statement}\n\nTheir code so far:\n${$("code").value}`, { system: "Give one short hint toward the next step. Don't give the full solution or code.", onText: t => ($("reviewOut").innerHTML = md(t)) }); }
    catch (e) { $("reviewOut").innerHTML = `<p class="err">${esc(e.message)}</p>`; }
  };
  $("review").onclick = async () => {
    if (!prob) return;
    $("reviewOut").innerHTML = "<p class='muted'>Reviewing…</p>";
    try {
      await ai(`Problem:\n${prob.statement}\n\nExamples:\n${prob.examples.map(e => `in: ${e.input} → out: ${e.output}`).join("\n")}\n\nCandidate's ${D.profile.lang} code:\n${$("code").value}`, {
        system: "You review interview code. In Markdown: ### Correct? (yes/no and why, walking one example), ### Complexity (time and space), ### Improve (1-3 bullets), and only if it's wrong ### Fixed version as a code block.",
        onText: t => ($("reviewOut").innerHTML = md(t)),
      });
    } catch (e) { $("reviewOut").innerHTML = `<p class="err">${esc(e.message)}</p>`; }
  };

  // ---------------- roadmap ----------------
  $("makePlan").onclick = async () => {
    $("makePlan").disabled = true; $("rState").textContent = "Building your roadmap…";
    try {
      const t = await ai(`${ctx()}\n\nLength: ${$("weeks").value} weeks.`, {
        json: true,
        system: `You are a placement mentor. From the resume, target role and level, build a week-by-week interview prep roadmap that fills their gaps and builds on what they know. Return JSON only: {"summary":"2 sentences on their strengths and the main gaps","weeks":[{"title":"Week 1: …","goal":"…","topics":["…"],"problems":[{"name":"exact LeetCode problem title","difficulty":"Easy|Medium|Hard"}],"project":"optional resume-related task or empty"}]}. 3-5 topics and 4-6 real, well-known LeetCode problems per week.`,
      });
      const p = parseJSON(t);
      if (!p?.weeks?.length) throw new Error("The AI sent an incomplete roadmap. Try again.");
      D.plan = p; D.planDone = {}; save(); renderPlan(); $("rState").textContent = "";
    } catch (e) { $("rState").innerHTML = `<span class="err">${esc(e.message)}</span>`; }
    $("makePlan").disabled = false;
  };
  function renderPlan() {
    const p = D.plan; if (!p) return;
    const items = p.weeks.flatMap((w, wi) => [...(w.topics || []).map((_, i) => `w${wi}t${i}`), ...(w.problems || []).map((_, i) => `w${wi}p${i}`)]);
    const done = items.filter(k => D.planDone[k]).length;
    const slug = n => n.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    $("plan").hidden = false;
    $("plan").innerHTML = `<h2>Your roadmap</h2><p class="muted">${esc(p.summary)}</p><div class="pbar"><i style="width:${items.length ? Math.round(100 * done / items.length) : 0}%"></i></div><p class="muted">${done} of ${items.length} done</p>` +
      p.weeks.map((w, wi) => `<div class="week"><h3><span>${esc(w.title)}</span><button class="b" data-practise="${esc((w.topics || [])[0] || w.title)}">Practise this week</button></h3><p class="muted">${esc(w.goal || "")}</p>` +
        (w.topics || []).map((t, i) => `<label class="${D.planDone[`w${wi}t${i}`] ? "done" : ""}"><input type="checkbox" data-k="w${wi}t${i}" ${D.planDone[`w${wi}t${i}`] ? "checked" : ""}><span>Learn: ${esc(t)}</span></label>`).join("") +
        (w.problems || []).map((q, i) => `<label class="${D.planDone[`w${wi}p${i}`] ? "done" : ""}"><input type="checkbox" data-k="w${wi}p${i}" ${D.planDone[`w${wi}p${i}`] ? "checked" : ""}><span>Solve: <a href="https://leetcode.com/problems/${slug(q.name)}/" target="_blank" rel="noopener">${esc(q.name)}</a> · ${esc(q.difficulty || "")}</span></label>`).join("") +
        (w.project ? `<p class="muted">Project: ${esc(w.project)}</p>` : "") + `</div>`).join("");
    $("plan").querySelectorAll("input[data-k]").forEach(cb => (cb.onchange = () => { D.planDone[cb.dataset.k] = cb.checked; save(); renderPlan(); }));
    $("plan").querySelectorAll("[data-practise]").forEach(b => (b.onclick = () => { $("topic").value = b.dataset.practise; tab("coding"); $("newProblem").click(); }));
  }

  // ---------------- start ----------------
  window.__overlayWeb = { runPython, runJS, md }; // for checks from the console
  loadProfile(); status(); history_(); renderPlan();
  const start = location.hash.slice(1);
  tab(["profile", "interview", "coding", "roadmap"].includes(start) ? start : (signedIn() && D.profile.resume ? "interview" : "profile"));
  // "Practise again" from the Interviews page: /app?q=<question>&type=<type>#interview opens straight on that question.
  const qs = new URLSearchParams(location.search);
  if (qs.get("q")) {
    const type = Object.keys(FOCUS).includes(qs.get("type")) ? qs.get("type") : "general";
    current = { q: qs.get("q").slice(0, 400), type, t0: Date.now() };
    $("ivType").value = type; $("qBox").hidden = false; $("question").textContent = current.q;
    tab("interview");
    history.replaceState(null, "", `${location.pathname}#interview`);
  }
  syncInterviews(); // anything answered before signing in, or offline
  // Signing in or out in the top bar switches whose data is shown.
  let lastWho = who();
  setInterval(() => { if (who() !== lastWho) { lastWho = who(); D = ls.get(DATA(), {}); location.reload(); } }, 1500);
  addEventListener("overlay:account", status); // the top bar confirmed (or ended) the session after this page drew
  try { localStorage.removeItem("overlay.web.key"); localStorage.removeItem("overlay.web.model"); } catch {} // keys aren't used any more
})();
