// Full feature test of the real app: `RESUME=/path/to/resume.pdf npm run test:features`
// - Throwaway settings and sessions folder; your real Overlay settings are untouched.
// - Recording: spoken sentences (made with macOS `say`) are fed into the popup as the mic and the call audio,
//   then go through the app's real pipeline (worklet → main process → chunker → whisper → transcript).
//   Real-device capture is also measured, but macOS only allows it if the app that launched this test has
//   Microphone / System Audio permission; otherwise that check is skipped.
// Writes a JSON report to $REPORT (default: overlay-feature-report.json in the temp folder).
const { app, BrowserWindow, globalShortcut, ipcMain, clipboard } = require("electron");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "overlay-features-"));
const say = (text, file, rate) => {
  execFileSync("say", ["-o", path.join(tmp, "s.aiff"), text]);
  execFileSync("afconvert", ["-f", "WAVE", "-d", `LEI16@${rate}`, "-c", "1", path.join(tmp, "s.aiff"), file]);
};
const MIC_TEXT = "I would use a hash map to count how often each word appears.";
const THEM_TEXT = "Tell me about a project you built and the hardest problem you solved.";
say(MIC_TEXT, path.join(tmp, "mic.wav"), 48000);

app.commandLine.appendSwitch("disable-backgrounding-occluded-windows");
app.commandLine.appendSwitch("disable-renderer-backgrounding");
app.setPath("userData", path.join(tmp, "data"));
app.setPath("documents", path.join(tmp, "docs"));
fs.mkdirSync(path.join(tmp, "data"), { recursive: true });
fs.writeFileSync(path.join(tmp, "data", "settings.json"), JSON.stringify({
  version: 2, stt: "local", provider: "ollama", hiddenFromCapture: true, showTray: false, mode: "behavioral",
  autoAnswer: false, speakQuestions: false, checkUpdates: false, // switched on by their own checks
  name: "Gaurav", role: "Software Engineer Intern", company: "Test Co",
  // a 1.3 install with the old defaults: 1.4 moves ⌘↵ and ⇧⌘P (they clash with coding sites and VS Code)
  shortcuts: { answer: "CommandOrControl+Enter", hidden: "CommandOrControl+Shift+P" },
}));

// Keep a handle on every IPC handler so the test can call the same code the buttons call.
const handlers = new Map();
const realHandle = ipcMain.handle.bind(ipcMain);
ipcMain.handle = (ch, fn) => { handlers.set(ch, fn); return realHandle(ch, fn); };
const callMain = (ch, ...args) => handlers.get(ch)({}, ...args);

const rows = [];
const wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 20000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) { const v = await Promise.resolve().then(fn).catch(() => null); if (v) return v; await wait(200); }
  return null;
};
const all = () => BrowserWindow.getAllWindows().filter(w => !w.isDestroyed());
const homeWin = () => all().find(w => w.webContents.getURL().endsWith("home.html"));
const popup = () => all().find(w => w.webContents.getURL().endsWith("overlay.html"));
const js = (w, code) => w.webContents.executeJavaScript(code);

/** Runs one check. fn returns { ok, detail, partial } or throws. */
async function feature(area, name, fn) {
  const t0 = Date.now();
  let r;
  try { r = await fn(); } catch (e) { r = { ok: false, detail: e.message.split("\n")[0] }; }
  const status = r.skip ? "skip" : r.partial ? "partial" : r.ok ? "pass" : "fail";
  rows.push({ area, name, status, detail: r.detail ?? "", seconds: +((Date.now() - t0) / 1000).toFixed(1) });
  console.log(`${{ pass: "✔", fail: "✖", partial: "◐", skip: "–" }[status]} [${area}] ${name}${r.detail ? ` — ${r.detail}` : ""}`);
}

/** Share of pixels in a screen region that match the popup card's colour (0..1), via a tiny Python/PIL helper. */
function cardShare(rect, file, color) {
  execFileSync("screencapture", ["-x", `-R${rect.x},${rect.y},${rect.width},${rect.height}`, file]);
  const py = `import sys\nfrom PIL import Image\nim=Image.open(sys.argv[1]).convert("RGB").resize((80,80))\npx=list(im.getdata())\n` +
    (color ? `c=tuple(map(int,sys.argv[2].split(",")))\nprint(sum(1 for p in px if all(abs(a-b)<=10 for a,b in zip(p,c)))/len(px))`
           : `from collections import Counter\nprint(",".join(map(str,Counter(px).most_common(1)[0][0])))`);
  return execFileSync("python3", ["-I", "-c", py, file, ...(color ? [color] : [])]).toString().trim();
}

require(path.join(__dirname, "../dist/electron/main.js"));

app.whenReady().then(async () => {
  const resumePath = process.env.RESUME;
  let home, pop, resumeText = "";

  // ---------------- main window ----------------
  await feature("Main window", "Opens on launch", async () => {
    home = await until(async () => { const h = homeWin(); return h && !h.webContents.isLoading() && h.isVisible() && h; });
    return { ok: !!home };
  });
  await feature("Main window", "Profile fields load and save", async () => {
    await until(() => js(home, `$("name").value === "Gaurav"`));
    await js(home, `$("role").value = "SDE Intern"; $("role").dispatchEvent(new Event("input"))`);
    await wait(700);
    const saved = JSON.parse(fs.readFileSync(path.join(tmp, "data", "settings.json"), "utf8"));
    await js(home, `$("role").value = "Software Engineer Intern"; $("role").dispatchEvent(new Event("input"))`);
    return { ok: saved.role === "SDE Intern", detail: "typed role was saved to settings" };
  });
  await feature("Main window", "Ready checklist", async () => {
    const items = await until(() => js(home, `[...document.querySelectorAll("#checks .check")].map(c => c.querySelector(".dot").className.split(" ")[1] + ": " + c.querySelector(".what").textContent)`));
    const bad = (items || []).filter(i => !i.startsWith("on"));
    return { ok: !!items?.length, detail: `${items?.length} items, ${bad.length} not green: ${bad.map(b => b.split(": ")[1]).join(" | ")}` };
  });

  // ---------------- resume ----------------
  await feature("Resume", resumePath ? `Upload ${path.basename(resumePath)}` : "Upload", async () => {
    if (!resumePath) return { skip: true, detail: "set RESUME=/path/to/resume" };
    const r = await callMain("resume:read", resumePath);
    if (!r.ok) return { ok: false, detail: r.error };
    resumeText = r.text;
    const words = resumeText.split(/\s+/).length;
    await js(home, `go("interview")`);
    const info = await until(() => js(home, `$("resumeInfo").textContent`));
    return { ok: words > 100, detail: `${words} words read; page shows "${(info || "").slice(0, 60)}"` };
  });
  await feature("Resume", "Text kept as you uploaded it", async () => {
    if (!resumeText) return { skip: true };
    const box = await js(home, `$("resume").value`);
    return { ok: box.length > 200 && /Gaurav/i.test(box), detail: `${box.length} characters in the editable box` };
  });
  await feature("Resume", "Unsupported file refused clearly", async () => {
    const f = path.join(tmp, "photo.png"); fs.writeFileSync(f, "x");
    const r = await callMain("resume:read", f);
    return { ok: !r.ok && /Can't read \.png/.test(r.error), detail: r.error };
  });

  // ---------------- shortcuts ----------------
  await feature("Shortcuts", "Show/hide (⌃Space) registered", async () => ({ ok: globalShortcut.isRegistered("Control+Space") }));
  await feature("Shortcuts", "Old ⌘↵ / ⇧⌘P defaults moved off coding-site and VS Code keys", async () => {
    const sc = (await callMain("settings:get")).settings.shortcuts;
    return { ok: sc.answer === "Control+Enter" && sc.hidden === "Control+Command+H", detail: `answer ${sc.answer}, hidden ${sc.hidden}` };
  });
  await feature("Shortcuts", "Interview keys OFF before interview", async () => ({ ok: !globalShortcut.isRegistered("Control+Enter") && !globalShortcut.isRegistered("CommandOrControl+Enter"), detail: "⌃↵ and ⌘↵ free for other apps" }));
  await feature("Shortcuts", "Detects ChatGPT's ⌥Space", async () => {
    const known = await callMain("shortcuts:known");
    return { ok: known["Alt+SPACE"] === "ChatGPT quick bar", detail: Object.entries(known).map(([k, v]) => `${k} → ${v}`).join(", ") };
  });
  await feature("Shortcuts", "Shortcuts page shows clash label", async () => {
    await js(home, `go("shortcuts")`);
    const label = await until(() => js(home, `(t => /used by/.test(t) && t)([...document.querySelectorAll(".preset")].map(b => b.textContent).join(" | "))`), 5000)
      ?? await js(home, `[...document.querySelectorAll(".preset")].map(b => b.textContent).join(" | ")`);
    await js(home, `go("interview")`);
    return { ok: /used by ChatGPT/.test(label || ""), detail: label };
  });

  // ---------------- AI models ----------------
  await feature("AI models", "Ollama detected + models listed", async () => {
    const st = await callMain("ollama:status");
    const m = await callMain("models:ollama");
    return { ok: st.running && m.models.length > 0, detail: `running=${st.running}, ${m.models.map(x => `${x.name} (${(x.size / 1e9).toFixed(1)} GB${x.vision ? ", vision" : ""})`).join(", ")}, ${(st.freeBytes / 1e9).toFixed(1)} GB free` };
  });
  await feature("AI models", "Claude without a key gives a clear error", async () => {
    await callMain("settings:set", { provider: "claude" });
    const r = await callMain("ask", { transcript: [{ who: "them", text: "hi" }] });
    await callMain("settings:set", { provider: "ollama" });
    return { ok: !r.ok && /API key/.test(r.error), detail: r.error };
  });
  await feature("AI models", "Free cloud API without a key gives a clear error", async () => {
    await callMain("settings:set", { provider: "cloud" });
    const r = await callMain("ask", { transcript: [{ who: "them", text: "hi" }] });
    await callMain("settings:set", { provider: "ollama" });
    return { ok: !r.ok && /key/.test(r.error), detail: r.error };
  });

  // ---------------- interview popup ----------------
  await feature("Interview", "Start interview opens popup, hides main window", async () => {
    await js(home, `$("startBtn").click()`);
    pop = await until(async () => { const p = popup(); return p && !p.webContents.isLoading() && p.isVisible() && p; });
    return { ok: !!pop && !homeWin().isVisible() };
  });
  await feature("Shortcuts", "Interview keys ON during interview (⌘↵ left to the coding site)", async () => ({ ok: globalShortcut.isRegistered("Control+Enter") && globalShortcut.isRegistered("Control+Command+M") && !globalShortcut.isRegistered("CommandOrControl+Enter") && !globalShortcut.isRegistered("CommandOrControl+Shift+P") }));

  await feature("Hidden from screen share", "Popup invisible to screen capture", async () => {
    const b = pop.getBounds();
    const rect = { x: b.x + 30, y: b.y + 60, width: b.width - 60, height: b.height - 140 }; // inside the card
    // A white backdrop behind the (translucent black) popup, so "hidden" can't be confused with a dark window behind it.
    const backdrop = new BrowserWindow({ ...b, frame: false, show: false, focusable: false, backgroundColor: "#FFFFFF", hasShadow: false });
    backdrop.showInactive(); pop.moveTop();
    try {
    await callMain("settings:set", { hiddenFromCapture: false }); await wait(600);
    const card = cardShare(rect, path.join(tmp, "off.png"));
    const visibleShare = +cardShare(rect, path.join(tmp, "off2.png"), card);
    await callMain("settings:set", { hiddenFromCapture: true }); await wait(600);
    const hiddenShare = +cardShare(rect, path.join(tmp, "on.png"), card);
    return { ok: visibleShare > 0.5 && hiddenShare < 0.2, detail: `card colour fills ${(visibleShare * 100) | 0}% of a capture when visible, ${(hiddenShare * 100) | 0}% when hidden` };
    } finally { backdrop.destroy(); }
  });

  // ---------------- recording ----------------
  await feature("Recording", "Listening starts (whisper + mic + system audio)", async () => {
    // Wait until setup has fully finished ("starting…" means it's still opening the mic / call audio).
    const st = await until(() => js(pop, `(t => /listening/.test(t) && !/not|starting/.test(t) ? t : "")($("stt").textContent)`), 45000);
    return { ok: !!st, detail: st || (await js(pop, `$("notice").textContent || $("stt").textContent`)) };
  });

  // Real devices: when this test is launched from another app (a terminal, an AI tool), macOS applies THAT app's
  // Microphone / System Audio permissions, and returns silence if it has none. Measure what actually arrives.
  const level = await js(pop, `new Promise(async res => {
    const s = live.mic?.stream; if (!s) return res(-1);
    const ctx = new AudioContext(); const an = ctx.createAnalyser(); ctx.createMediaStreamSource(s).connect(an);
    const b = new Float32Array(2048); let peak = 0;
    for (let i = 0; i < 15; i++) { await new Promise(r => setTimeout(r, 100)); an.getFloatTimeDomainData(b); for (const v of b) peak = Math.max(peak, Math.abs(v)); }
    ctx.close(); res(peak);
  })`);
  await feature("Recording", "Real microphone delivers sound", async () => level > 0.001
    ? { ok: true, detail: `peak level ${level.toFixed(3)}` }
    : { skip: true, detail: "macOS gave this test run silence (the app that launched it has no mic permission). Check in the installed app." });

  // Feed real recorded speech through the app's own pipeline: worklet → main process → phrase chunker → whisper → transcript.
  const b64 = f => fs.readFileSync(f).toString("base64");
  say(THEM_TEXT, path.join(tmp, "them.wav"), 48000);
  await js(pop, `(async () => {
    const make = (b64, delayMs) => async () => {
      const ctx = new AudioContext();
      const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
      const audio = await ctx.decodeAudioData(bytes.buffer);
      const dest = ctx.createMediaStreamDestination();
      const src = ctx.createBufferSource(); src.buffer = audio; src.connect(dest); src.start(ctx.currentTime + delayMs / 1000);
      return dest.stream;
    };
    stopMic(); live.contexts.forEach(c => c.state !== "closed" && c.close()); live.streams.forEach(s => s.getTracks().forEach(t => t.stop()));
    live = { contexts: [], streams: [], sockets: [], mic: null, micSink: null };
    navigator.mediaDevices.getUserMedia = make(${JSON.stringify(b64(path.join(tmp, "mic.wav")))}, 500);
    navigator.mediaDevices.getDisplayMedia = make(${JSON.stringify(b64(path.join(tmp, "them.wav")))}, 6000);
    await overlay.stopLocalStt();
    await startListening();
  })()`);
  await feature("Recording", "Your voice → \"You\" line", async () => {
    const line = await until(() => js(pop, `transcript.find(t => t.who === "me")?.text || ""`), 25000);
    return { ok: !!line && /hash ?map/i.test(line), partial: !!line && !/hash ?map/i.test(line), detail: line ? `heard: "${line}"` : "nothing transcribed" };
  });
  await feature("Recording", "Interviewer (call audio) → \"Them\" line", async () => {
    const line = await until(() => js(pop, `transcript.find(t => t.who === "them")?.text || ""`), 25000);
    return { ok: !!line && /project/i.test(line), partial: !!line && !/project/i.test(line), detail: line ? `heard: "${line}"` : "nothing transcribed" };
  });

  // ---------------- answers ----------------
  let firstAnswer = "";
  await feature("Answers", "Behavioral answer uses your resume", async () => {
    if (!(await js(pop, `transcript.some(t => t.who === "them")`))) await js(pop, `addLine("them", ${JSON.stringify(THEM_TEXT)})`);
    await js(pop, `ask()`);
    firstAnswer = await until(() => js(pop, `answers[0]?.by ? answers[0].md : ""`), 90000) || "";
    const by = await js(pop, `answers[0]?.by || ""`);
    const terms = [...new Set((resumeText.match(/\b[A-Z][A-Za-z0-9+.#-]{3,}\b/g) || []))].filter(t => !/^(Gaurav|Software|Engineer|Intern|Tell|Project)$/.test(t));
    const used = terms.filter(t => firstAnswer.includes(t)).slice(0, 6);
    return { ok: used.length >= 2, partial: used.length === 1, detail: `${by}; resume terms used: ${used.join(", ") || "none"}` };
  });
  await feature("Answers", "Coding answer has working code", async () => {
    await callMain("settings:set", { mode: "coding" });
    await js(pop, `addLine("them", "Write a function that reverses a singly linked list."); ask()`);
    const md = await until(() => js(pop, `answers[1]?.by ? answers[1].md : ""`), 90000) || "";
    const by = await js(pop, `answers[1]?.by || ""`);
    await callMain("settings:set", { mode: "behavioral" });
    return { ok: /```/.test(md) && /(def |function |->|class |next)/.test(md), detail: `${by}; ${/```/.test(md) ? "code block present" : "no code block"}` };
  });
  await feature("Answers", "Ask bar: type a question, get the answer", async () => {
    const shown = await js(pop, `$("chat").offsetHeight > 0 && $("sendBtn").offsetHeight > 0 && !document.getElementById("hint")`);
    await js(pop, `openChat()`);
    const focused = await until(() => pop.isFocusable() && js(pop, `document.activeElement === $("chat")`), 5000);
    await js(pop, `$("chat").value = "What is the time complexity of binary search?"; $("askRow").requestSubmit()`);
    await wait(300);
    const released = !pop.isFocusable() && (await js(pop, `$("chat").value === "" && $("chat").offsetHeight > 0`));
    const md = await until(() => js(pop, `answers[2]?.by ? answers[2].md : ""`), 90000) || "";
    return {
      ok: shown && !!focused && released && /log/i.test(md),
      detail: `bar always visible, no hints line: ${shown}; took focus on click: ${!!focused}; gave focus back after sending: ${released}; answer: ${md.replace(/\s+/g, " ").slice(0, 70)}`,
    };
  });
  await feature("Answers", "History ‹ › between answers", async () => {
    await js(pop, `$("prevBtn").click(); $("prevBtn").click()`);
    const a = await js(pop, `$("pos").textContent`);
    await js(pop, `$("nextBtn").click()`);
    const b = await js(pop, `$("pos").textContent`);
    return { ok: a === "1/3" && b === "2/3", detail: `${a} → ${b}` };
  });
  await feature("Answers", "Copy answer", async () => {
    const before = await clipboard.readText(); // async in Electron 45
    await js(pop, `$("copyBtn").click()`);
    await wait(300);
    const copied = await clipboard.readText();
    await clipboard.writeText(before); // put your clipboard back
    return { ok: copied.length > 20 && copied !== before, detail: `${copied.length} characters copied (your clipboard was restored)` };
  });
  // ---------------- rewrite buttons (1.4.0) ----------------
  await feature("Answers", "Rewrite: shorter", async () => {
    await js(pop, `showAnswer(1)`); // the coding answer, which is long
    const before = await js(pop, `answers[1].md.length`);
    const shown = await js(pop, `!$("redo").hidden`);
    const n = await js(pop, `answers.length`);
    await js(pop, `document.querySelector('#redo [data-style="shorter"]').click(); 0`);
    const a = await until(() => js(pop, `answers[${n}]?.by ? answers[${n}] : null`), 90000);
    return { ok: shown && !!a && a.md.length < before && /shorter/.test(a.by), detail: a ? `${before} → ${a.md.length} characters; ${a.by}` : "no rewrite" };
  });
  await feature("Answers", "Rewrite: add an example", async () => {
    const n = await js(pop, `answers.length`);
    await js(pop, `showAnswer(0); document.querySelector('#redo [data-style="example"]').click(); 0`);
    const a = await until(() => js(pop, `answers[${n}]?.by ? answers[${n}] : null`), 90000);
    return { ok: !!a && a.md.length > 40 && /example/.test(a.by), detail: a ? `${a.by}: ${a.md.replace(/\s+/g, " ").slice(0, 70)}` : "no rewrite" };
  });

  // ---------------- loopholes fixed in 1.4.0 ----------------
  await feature("Security", "Windows can't be navigated away from Overlay's own pages", async () => {
    await js(pop, `location.href = "https://example.com"; 0`).catch(() => {});
    await wait(800);
    const url = pop.webContents.getURL();
    return { ok: url.endsWith("overlay.html"), detail: `still on ${path.basename(url)}` };
  });
  await feature("Security", "Session files: only .md names inside the sessions folder", async () => {
    const outside = await callMain("sessions:read", "../data/settings.json");
    let blocked = false;
    try { await callMain("practice:save", "#!/bin/sh", "evil.command"); } catch { blocked = true; }
    return { ok: outside === "" && blocked, detail: `read ../settings.json → ${outside === "" ? "refused" : "LEAKED"}; save as .command → ${blocked ? "refused" : "WRITTEN"}` };
  });
  await feature("Security", "Unknown API key names are refused", async () => {
    let blocked = false;
    try { await callMain("key:set", "../../evil", "x"); } catch { blocked = true; }
    return { ok: blocked };
  });

  // ---------------- auto-answer (1.3.0) ----------------
  // Lines arrive the way whisper delivers them (stt:text from the main process); nobody presses the answer key.
  const heard = text => pop.webContents.send("stt:text", "them", text);
  await feature("Auto-answer", "Answers as soon as they ask, no key press", async () => {
    await callMain("settings:set", { autoAnswer: true });
    const lit = await until(() => js(pop, `$("autoBtn").classList.contains("lit")`));
    const n = await js(pop, `answers.length`), t0 = Date.now();
    heard("What is the difference between a list and a tuple in Python");
    const md = await until(() => js(pop, `answers.length > ${n} && answers[${n}].by ? answers[${n}].md : ""`), 90000) || "";
    return { ok: !!lit && /tuple/i.test(md) && /mutable|change/i.test(md), detail: `done ${((Date.now() - t0) / 1000).toFixed(1)} s after the question (no key, button lit: ${!!lit}); ${await js(pop, `answers[${n}]?.by || ""`)}` };
  });
  await feature("Auto-answer", "Small talk doesn't trigger an answer", async () => {
    const n = await js(pop, `answers.length`);
    heard("Okay, let me share my screen."); heard("Great, thanks.");
    await wait(2500);
    const m = await js(pop, `answers.length`);
    return { ok: m === n, detail: `${m - n} answers started for "Okay, let me share my screen." / "Great, thanks."` };
  });
  await feature("Auto-answer", "A question in two sentences is answered once", async () => {
    const n = await js(pop, `answers.length`);
    heard("How would you design a rate limiter?"); await wait(400); heard("Assume it runs across many servers.");
    await until(() => js(pop, `answers.length > ${n} && !!answers[answers.length - 1].by`), 90000);
    await wait(1500);
    const m = await js(pop, `answers.length`);
    return { ok: m === n + 1, detail: `${m - n} answer(s) for a two-sentence question` };
  });
  await callMain("settings:set", { autoAnswer: false });

  await feature("Answers", "Screenshot question", async () => {
    // Put a known coding question on screen, so the answer proves the model read it.
    const d = require("electron").screen.getDisplayNearestPoint(require("electron").screen.getCursorScreenPoint()).workArea;
    const q = new BrowserWindow({ x: d.x + 40, y: d.y + 120, width: 900, height: 300, show: false, frame: false, alwaysOnTop: true, focusable: false });
    await q.loadURL(`data:text/html,<body style="margin:0;background:white;font:bold 40px Menlo;padding:40px">Question 7: write a Python function is_palindrome(s) that ignores case.</body>`);
    q.showInactive(); await wait(500);
    try {
      await js(pop, `screenshot()`);
      const shot = await until(() => js(pop, `pendingShot`), 10000);
      if (!shot) return { ok: false, detail: "screen capture failed (Screen Recording permission)" };
      // Taking the screenshot starts loading the vision model; give it the few seconds a person takes to ask.
      const loaded = await until(async () => (await (await fetch("http://127.0.0.1:11434/api/ps")).json()).models.some(m => /gemma|llava|vision|vl/i.test(m.name)), 15000);
      const n = await js(pop, `answers.length`);
      const textModel = (await callMain("settings:get")).settings.ollamaModel; // the model that must come back after
      await js(pop, `addLine("them", "Can you solve the question on my screen?"); ask()`); // resolves when the answer is done
      const md = await js(pop, `answers[${n}]?.md || ""`);
      if (/No vision model installed/.test(md)) return { partial: true, detail: "no vision model installed, so the screenshot was skipped" };
      const read = /palindrome/i.test(md) && /lower\(\)|casefold|\[::-1\]/.test(md);
      const back = await until(async () => (await (await fetch("http://127.0.0.1:11434/api/ps")).json()).models.some(m => m.name === textModel), 30000);
      return { ok: read && !!back, partial: !read && !!md, detail: `${read ? "solved the on-screen question" : "answer didn't match the on-screen question"}; ${await js(pop, `answers[${n}]?.by || ""`)}; vision model preloaded: ${!!loaded}; text model back after: ${!!back}; image ${(shot.length * 0.75 / 1e6).toFixed(1)} MB` };
    } finally { q.destroy(); }
  });

  // ---------------- browser extension + your solved problems ----------------
  await feature("Browser extension", "Question from the browser reaches the popup and is answered", async () => {
    const { key, port } = await callMain("bridge:info");
    const ext = "chrome-extension://overlaytest";
    const problem = { source: "LeetCode", url: "https://leetcode.com/problems/valid-palindrome-ii/", title: "680. Valid Palindrome II",
      statement: "Given a string s, return true if the s can be palindrome after deleting at most one character from it.\nExample: s = \"abca\" → true (delete 'c').", code: "" };
    const post = (k, origin) => fetch(`http://127.0.0.1:${port}/problem`, { method: "POST", headers: { "x-overlay-key": k, origin, "content-type": "application/json" }, body: JSON.stringify(problem) }).then(r => r.status);
    const refused = [await post("wrong-key", ext), await post(key, "https://evil.example")];
    const sent = await post(key, ext);
    const pill = await until(() => js(pop, `!$("pageBtn").hidden && $("pageBtn").textContent`), 5000);
    const n = await js(pop, `answers.length`);
    await js(pop, `addLine("them", "Can you solve the problem I just opened?"); ask()`);
    const md = await js(pop, `answers[${n}]?.md || ""`), by = await js(pop, `answers[${n}]?.by || ""`);
    await js(pop, `$("pageBtn").click()`);
    const cleared = await until(() => js(pop, `$("pageBtn").hidden`), 3000);
    const solved = /palindrom/i.test(md) && /(delet|skip|remov)/i.test(md);
    return { ok: sent === 200 && refused.join() === "401,403" && !!pill && solved && /question from LeetCode/.test(by) && cleared,
      detail: `wrong key → ${refused[0]}, web page → ${refused[1]}, extension → ${sent}; pill "${pill}"; answer solves it: ${solved}; ${by}; cleared by click: ${!!cleared}` };
  });
  await feature("Your solved problems", "Your own solution is used when they ask it", async () => {
    // A stand-in practice server with one solved problem in C++.
    const srv = require("node:http").createServer((req, res) => {
      const j = (c, b) => { res.writeHead(c, { "content-type": "application/json" }); res.end(JSON.stringify(b)); };
      if (req.headers.authorization !== "Bearer ft-token" && !req.url.startsWith("/api/public/")) return j(401, {});
      if (req.url === "/api/auth/me") return j(200, { user: { handle: "ft" } });
      if (req.url.startsWith("/api/public/")) return j(200, { stats: { totalSolved: 250, platforms: { leetcode: {} } }, topicStrengths: [["Array", 50], ["Linked List", 30]] });
      if (req.url.startsWith("/gitapi/api/problems?")) return j(200, { items: [{ platform: "leetcode", number: "206" }], nextCursor: null });
      if (req.url === "/gitapi/api/problems/leetcode/206") return j(200, { item: { platform: "leetcode", number: "206", title: "Reverse Linked List", difficulty: "easy", language: "cpp",
        code: "ListNode* reverseList(ListNode* head) {\n    ListNode* prev = nullptr;\n    while (head) { ListNode* next = head->next; head->next = prev; prev = head; head = next; }\n    return prev;\n}", questionMarkdown: "Given the head of a singly linked list, reverse the list, and return the reversed list." } });
      j(404, {});
    }).listen(17396, "127.0.0.1");
    try {
      await callMain("settings:set", { libraryUrl: "http://127.0.0.1:17396", useLibrary: true });
      await callMain("key:set", "library", "ft-token");
      const st = await callMain("library:test");
      await callMain("bridge:clear");
      const n = await js(pop, `answers.length`);
      await js(pop, `addLine("them", "Okay, next one. Reverse a singly linked list and return the new head."); ask()`);
      const md = await js(pop, `answers[${n}]?.md || ""`), by = await js(pop, `answers[${n}]?.by || ""`);
      const own = /```(cpp|c\+\+)/i.test(md) && /prev/.test(md);
      const leak = /saved solution|previous(ly)? solved|from my (notes|repo|library)|solved problems/i.test(md);
      return { ok: st.connected && st.solved === 1 && own && !leak && /your solution/.test(by),
        detail: `connected: ${st.connected}, ${st.solved} solved, record: "${st.record.slice(0, 40)}…"; answer in C++ with your prev approach: ${own}; mentions the source: ${leak}; ${by}` };
    } finally {
      srv.close();
      await callMain("settings:set", { libraryUrl: "" });
      await callMain("library:test");
    }
  });

  // ---------------- popup controls ----------------
  await feature("Popup", "Mic mute turns the mic off and back on", async () => {
    const was = await js(pop, `!!live.mic`);
    await js(pop, `toggleMute()`); await wait(400);
    const off = await js(pop, `live.mic === null && $("muteBtn").textContent`);
    await js(pop, `toggleMute()`);
    const on = await until(() => js(pop, `!!live.mic && $("muteBtn").textContent`));
    return { ok: was && off === "mic off" && on === "mic on", detail: `before: ${was ? "on" : "off"} → muted: ${off} → ${on}` };
  });
  await feature("Popup", "Timer runs", async () => {
    const t = await js(pop, `$("timer").textContent`);
    return { ok: /● \d\d:\d\d/.test(t) && t !== "● 00:00", detail: t };
  });
  await feature("Popup", "Minimize and expand", async () => {
    await js(pop, `$("collapseBtn").click()`); await wait(400);
    const small = pop.getBounds().height;
    await js(pop, `$("collapseBtn").click()`); await wait(400);
    return { ok: small === 62 && pop.getBounds().height === 500, detail: `${small}px → ${pop.getBounds().height}px` };
  });
  await feature("Popup", "End needs two clicks", async () => {
    await js(pop, `$("endBtn").click()`); await wait(300);
    const asks = await js(pop, `$("endBtn").textContent`);
    await js(pop, `$("endBtn").click()`);
    const back = await until(() => !popup() && homeWin()?.isVisible());
    return { ok: asks === "end?" && !!back, detail: "first click shows \"end?\", second ends; main window returns" };
  });
  await feature("Recording", "Mic and audio stop after the interview", async () => ({ ok: !popup(), detail: "popup (and its mic + system audio) destroyed" }));
  await feature("Shortcuts", "Interview keys OFF again after", async () => ({ ok: !globalShortcut.isRegistered("Control+Enter") && globalShortcut.isRegistered("Control+Space") }));

  // ---------------- sessions ----------------
  const dir = path.join(tmp, "docs", "Overlay Sessions");
  let file = "";
  await feature("Sessions", "Session saved with transcript + answers", async () => {
    file = fs.readdirSync(dir)[0];
    const md = fs.readFileSync(path.join(dir, file), "utf8");
    const you = /\*\*You:\*\*/.test(md), them = /\*\*Them:\*\*/.test(md), n = (md.match(/^### \d+\./gm) || []).length;
    return { ok: you && them && n >= 3, detail: `${file}: You lines ${you ? "yes" : "no"}, Them lines ${them ? "yes" : "no"}, ${n} answers` };
  });
  await feature("Sessions", "Main window opens the finished session", async () => ({ ok: (await until(() => js(homeWin(), `page === "sessions" && current`))) === file }));
  await feature("Sessions", "AI recap", async () => {
    const t0 = Date.now();
    await js(homeWin(), `$("recapBtn").click()`);
    const st = await until(() => js(homeWin(), `!$("recapBtn").disabled && $("recapState").textContent`), 180000);
    const md = fs.readFileSync(path.join(dir, file), "utf8");
    return { ok: /^✓/.test(st || "") && /## Recap/.test(md) && /Work on/i.test(md), detail: `${st || "timed out"} in ${((Date.now() - t0) / 1000).toFixed(0)} s` };
  });

  // ---------------- edge cases (bugs fixed in 1.2.2) ----------------
  await feature("Edge cases", "Shortcut recording cancels when you click away", async () => {
    await js(homeWin(), `go("shortcuts")`); await wait(800);
    await js(homeWin(), `document.querySelector("#shortcutList .keycap").click()`); await wait(400);
    const paused = !globalShortcut.isRegistered("Control+Space");
    await js(homeWin(), `document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }))`); await wait(600);
    const back = globalShortcut.isRegistered("Control+Space") && !(await js(homeWin(), `recording`));
    return { ok: paused && back, detail: `paused while recording: ${paused}; back on after clicking away: ${back}` };
  });
  await feature("Edge cases", "Same keys for two actions are flagged", async () => {
    const st = await callMain("shortcuts:set", "chat", "Control+Enter");
    await callMain("shortcuts:set", "chat", "CommandOrControl+Shift+Space");
    return { ok: st.chat.status === "duplicate" && st.chat.conflict === "answer", detail: `"Type a question" set to ⌃↵ → ${st.chat.status} (same as ${st.chat.conflict})` };
  });

  // Make the next interview's file name collide with an existing one (same minute, same company).
  const p2 = n => String(n).padStart(2, "0"), now = new Date();
  const clash = `${now.getFullYear()}-${p2(now.getMonth() + 1)}-${p2(now.getDate())} ${p2(now.getHours())}-${p2(now.getMinutes())} Test Co.md`;
  if (!fs.existsSync(path.join(dir, clash))) fs.writeFileSync(path.join(dir, clash), "earlier interview — must survive");
  await feature("Edge cases", "Popup opens on screen after a monitor is unplugged", async () => {
    await callMain("settings:set", { position: { x: -6000, y: -4000 } });
    await js(homeWin(), `go("interview"); $("startBtn").click()`);
    const p = await until(async () => { const w = popup(); return w && !w.webContents.isLoading() && w; });
    const b = p.getBounds(), a = require("electron").screen.getPrimaryDisplay().workArea;
    return { ok: b.x >= a.x && b.y >= a.y && b.x < a.x + a.width && b.y < a.y + a.height, detail: `saved at (-6000, -4000) → opened at (${b.x}, ${b.y})` };
  });
  await feature("Edge cases", "No call audio: mic keeps working + clear message", async () => {
    const p = popup();
    await until(() => js(p, `!/starting/.test($("stt").textContent)`), 30000);
    const r = await js(p, `(async () => {
      stopMic(); live.contexts.forEach(c => c.state !== "closed" && c.close()); live.streams.forEach(s => s.getTracks().forEach(t => t.stop()));
      live = { contexts: [], streams: [], sockets: [], mic: null, micSink: null };
      navigator.mediaDevices.getDisplayMedia = () => Promise.reject(new Error("Permission denied"));
      await overlay.stopLocalStt(); await startListening();
      return { mic: !!live.mic, stt: $("stt").textContent, notice: $("notice").textContent };
    })()`);
    return { ok: r.mic && /you only/.test(r.stt) && /Screen Recording/.test(r.notice), detail: `mic ${r.mic ? "on" : "off"}; "${r.stt}"; "${r.notice.slice(0, 55)}…"` };
  });
  await feature("Edge cases", "Screenshot with hiding off leaves the popup out", async () => {
    await callMain("settings:set", { hiddenFromCapture: false });
    const p = popup(), before = p.getOpacity();
    const shot = callMain("screenshot"); await wait(60);
    const during = p.getOpacity(); await shot; await wait(100);
    const after = p.getOpacity();
    await callMain("settings:set", { hiddenFromCapture: true });
    return { ok: during === 0 && Math.abs(after - before) < 0.01, detail: `popup opacity ${before.toFixed(2)} → ${during} while capturing → ${after.toFixed(2)}` };
  });
  await feature("Edge cases", "Two interviews in the same minute keep separate files", async () => {
    const p = popup();
    await js(p, `addLine("them", "A second interview question?")`); await wait(600);
    await js(p, `finish(); 0`); // don't wait on the popup: finishing closes it
    await until(() => !popup());
    const files = fs.readdirSync(dir).filter(f => f.includes(clash.replace(".md", "")));
    const kept = fs.readFileSync(path.join(dir, clash), "utf8").includes("must survive");
    return { ok: kept && files.length === 2, detail: `${files.join("  +  ")}; earlier file ${kept ? "kept" : "OVERWRITTEN"}` };
  });
  await feature("Edge cases", "Ending an empty interview doesn't open a missing session", async () => {
    const count = fs.readdirSync(dir).length;
    await js(homeWin(), `$("startBtn").click()`);
    const p = await until(async () => { const w = popup(); return w && !w.webContents.isLoading() && w; });
    await until(() => js(p, `!!S`));
    await js(p, `finish(); 0`);
    await until(() => !popup());
    const pg = await until(() => js(homeWin(), `page`));
    return { ok: pg === "interview" && fs.readdirSync(dir).length === count, detail: `main window shows "${pg}" page, no new file` };
  });

  // ---------------- likely questions + practice (1.3.0) ----------------
  const H = homeWin;
  let prepQs = [];
  await feature("Prep", "Predicts likely questions from resume + job", async () => {
    await callMain("settings:set", { jobDescription: "Software Engineer Intern. Python, REST APIs, machine learning basics, teamwork." });
    const t0 = Date.now();
    await js(H(), `go("interview"); $("prepBtn").click(); 0`);
    const st = await until(() => js(H(), `!$("prepBtn").disabled && $("prepState").textContent`), 240000) || "";
    prepQs = await js(H(), `prepQuestions(S.prep)`);
    const saved = (await callMain("settings:get")).settings.prep;
    return { ok: /^✓/.test(st) && prepQs.length >= 5 && saved.length > 100, detail: `${st} in ${((Date.now() - t0) / 1000).toFixed(0)} s; 1st: "${prepQs[0] || ""}"` };
  });
  await feature("Practice", "Asks your likely questions first", async () => {
    await js(H(), `$("prepPractice").click(); 0`);
    const q = await until(() => js(H(), `page === "practice" && !$("practiceGrade").disabled && $("practiceQuestion").textContent`), 30000);
    return { ok: !!q && q === prepQs[0], detail: `"${q}"` };
  });
  const ANSWER = "I built a machine learning project in Python: I cleaned the data, trained an XGBoost model and served it with FastAPI. The hardest part was missing data, which I fixed with better feature engineering.";
  await feature("Practice", "Typed answer gets a score + stronger answer", async () => {
    const t0 = Date.now();
    await js(H(), `$("practiceAnswer").value = ${JSON.stringify(ANSWER)}; $("practiceGrade").click(); 0`);
    const fb = await until(() => js(H(), `!$("practiceGrade").disabled && practice.rounds[0].feedback && $("practiceFeedback").textContent`), 180000) || "";
    const score = await js(H(), `practice.rounds[0].score`);
    return { ok: score != null && /stronger answer/i.test(fb), detail: `score ${score}/10 in ${((Date.now() - t0) / 1000).toFixed(0)} s; "${await js(H(), `$("practiceScore").textContent`)}"` };
  });
  await feature("Practice", "Answer out loud → written down, mic off after", async () => {
    await js(H(), `$("practiceNext").click(); 0`);
    await until(() => js(H(), `practice.rounds.length === 2 && !$("practiceGrade").disabled`), 60000);
    await js(H(), `(() => {
      const bytes = Uint8Array.from(atob(${JSON.stringify(b64(path.join(tmp, "mic.wav")))}), c => c.charCodeAt(0));
      navigator.mediaDevices.getUserMedia = async () => {
        const ctx = new AudioContext(); const audio = await ctx.decodeAudioData(bytes.slice().buffer);
        const dest = ctx.createMediaStreamDestination(); const src = ctx.createBufferSource();
        src.buffer = audio; src.connect(dest); src.start(ctx.currentTime + 0.5); return dest.stream;
      };
    })()`);
    await js(H(), `$("practiceMic").click(); 0`);
    const on = await until(() => js(H(), `!!recorder && $("practiceMic").classList.contains("live")`), 30000);
    await wait(6500); // the sentence takes ~4 s
    await js(H(), `stopRecording()`); // waits for the last words
    const text = await until(() => js(H(), `$("practiceAnswer").value`), 8000) || "";
    const off = !(await js(H(), `!!recorder`));
    return { ok: !!on && off && /hash ?map/i.test(text), detail: `heard: "${text}"; mic off after: ${off}` };
  });
  await feature("Practice", "AI interviewer asks new questions after your list", async () => {
    await js(H(), `practice.queue = []; $("practiceNext").click(); 0`);
    const q = await until(() => js(H(), `practice.rounds.length === 3 && !$("practiceGrade").disabled && $("practiceQuestion").textContent`), 120000) || "";
    const asked = await js(H(), `practice.rounds.slice(0, 2).map(r => r.question)`);
    return { ok: q.length > 15 && !asked.includes(q), detail: `"${q}"` };
  });
  await feature("Practice", "Questions read out loud", async () => {
    await js(H(), `speak("Tell me about yourself.")`);
    const speaking = await until(() => js(H(), `speechSynthesis.speaking`), 3000);
    await js(H(), `speechSynthesis.cancel()`);
    return { ok: !!speaking, detail: speaking ? "macOS voice spoke the question" : "nothing spoken" };
  });
  await feature("Practice", "Answer timer runs and is saved with the score", async () => {
    // The current question's timer must tick; the graded answer's time must be saved (0 s is fine: the test answers instantly).
    const a = await js(H(), `$("practiceTimer").textContent`); await wait(2200);
    const b = await js(H(), `$("practiceTimer").textContent`);
    const hist = await callMain("practice:history");
    const r0 = hist[0]?.rounds[0];
    const secs = t => +t.split(":")[0] * 60 + +t.split(":")[1];
    return { ok: /^\d+:\d\d$/.test(b) && secs(b) > secs(a) && typeof r0?.seconds === "number" && r0.score != null, detail: `timer ${a} → ${b}; saved: score ${r0?.score}/10 in ${r0?.seconds} s` };
  });
  await feature("Practice", "Progress: stats, chart, weak spots, retry", async () => {
    await js(H(), `renderProgress()`); await wait(500);
    const p = await js(H(), `({ stats: document.querySelectorAll("#progress .stat").length, dots: document.querySelectorAll("#progress svg circle.hit").length, retry: !!$("retryLow"), rows: document.querySelectorAll("#progress .alltable tbody tr").length, text: $("progress").querySelector(".stats").innerText.replace(/\\s+/g, " ") })`);
    return { ok: p.stats === 4 && p.dots >= 1 && p.retry && p.rows >= 1, detail: `${p.text}; ${p.dots} run(s) on the chart, ${p.rows} answer row(s)` };
  });
  let practiceFile = "";
  await feature("Practice", "Run saved to Sessions with scores", async () => {
    await js(H(), `$("practiceEnd").click(); 0`);
    practiceFile = await until(() => js(H(), `page === "sessions" && /Practice/.test(current) && $("sessionView").textContent.includes("Your answer") && current`), 20000) || "";
    const md = practiceFile ? fs.readFileSync(path.join(dir, practiceFile), "utf8") : "";
    const voice = /hash ?map/i.test(md);
    return { ok: /Practice/.test(practiceFile) && /Score/i.test(md) && md.includes(ANSWER.slice(0, 40)) && voice, detail: `${practiceFile}; graded answer + ungraded spoken answer kept: ${voice}` };
  });
  await feature("Sessions", "Export PDF", async () => {
    await js(H(), `$("pdfBtn").click(); 0`);
    const st = await until(() => js(H(), `!$("pdfBtn").disabled && $("recapState").textContent`), 30000) || "";
    const pdf = path.join(dir, practiceFile.replace(/\.md$/, ".pdf"));
    const ok = fs.existsSync(pdf) && fs.readFileSync(pdf).subarray(0, 4).toString() === "%PDF";
    return { ok, detail: `${st}${ok ? ` (${(fs.statSync(pdf).size / 1024).toFixed(0)} KB)` : ""}` };
  });

  // ---------------- updates and languages (1.4.0) ----------------
  await feature("Updates", "Checks GitHub for the latest version", async () => {
    const r = await callMain("update:check");
    if (!r?.reachable) return { skip: true, detail: "GitHub not reachable" };
    return { ok: /^\d+\.\d+\.\d+$/.test(r.latest) && /^\d+\.\d+\.\d+$/.test(r.current), detail: `latest ${r.latest}, this build ${r.current}, update offered: ${r.update ? r.update.version : "no"}` };
  });
  await feature("Languages", "Hindi switches listening to the multilingual model", async () => {
    await callMain("settings:set", { language: "hi" });
    const st = (await callMain("settings:get")).localStt;
    await js(H(), `go("listening")`); await wait(800);
    const label = await js(H(), `$("modelName").textContent + " · " + $("language").value`);
    await callMain("settings:set", { language: "en" });
    return { ok: st.multilingual && st.needs === "ggml-small.bin" && /Multilingual/.test(label), detail: `${label}; model ${st.model ? path.basename(st.model) : "not downloaded"}` };
  });

  // ---------------- listening setup ----------------
  await feature("Listening", "Local whisper installed + model present", async () => {
    const st = (await callMain("settings:get")).localStt;
    return { ok: st.ok, detail: `whisper ${st.binary ? "installed" : "missing"}, model ${st.model ? path.basename(st.model) : "missing"}` };
  });
  await feature("Listening", "Speechmatics without a key gives a clear error", async () => {
    const r = await callMain("stt:speechmatics-token");
    return { ok: !r.ok && /Speechmatics key/.test(r.error), detail: r.error };
  });

  const report = process.env.REPORT || path.join(os.tmpdir(), "overlay-feature-report.json");
  fs.writeFileSync(report, JSON.stringify(rows, null, 2));
  const count = s => rows.filter(r => r.status === s).length;
  console.log(`\n${count("pass")} pass · ${count("partial")} partial · ${count("fail")} fail · ${count("skip")} skipped\nreport: ${report}`);
  fs.rmSync(tmp, { recursive: true, force: true });
  app.exit(count("fail") ? 1 : 0);
});
