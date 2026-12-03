// The interview popup. It only exists while an interview runs; the microphone is used only here.
// `overlay` is the global from preload.ts; renderMarkdown and prettyAccelerator come from markdown.js / shortcuts.js.
const $ = id => document.getElementById(id);
let S = null;              // settings
let started = Date.now();
let transcript = [];       // { who: "me" | "them", text }
let answers = [];          // { md, by, question }
let idx = -1;
let pendingShot = null;
let micMuted = false;

// ================= click-through: only controls take the mouse =================
let resizing = false;
for (const el of document.querySelectorAll(".interactive, #answer")) {
  el.addEventListener("mouseenter", () => overlay.setClickThrough(false));
  el.addEventListener("mouseleave", () => { if (!chatOpen() && !resizing) overlay.setClickThrough(true); });
}

// ================= resize from the corner grip =================
// The window follows the pointer at most once a frame; the final size is saved for the next interview.
{
  const grip = $("grip");
  let start = null, want = null, queued = false;
  const send = (done = false) => overlay.resize(want, done);
  grip.addEventListener("pointerdown", e => {
    resizing = true; document.body.classList.add("resizing");
    grip.setPointerCapture(e.pointerId);
    // Window coordinates: the top-left corner stays put while resizing, so they move exactly with the pointer.
    start = { x: e.clientX, y: e.clientY, w: window.innerWidth, h: window.innerHeight };
    e.preventDefault();
  });
  grip.addEventListener("pointermove", e => {
    if (!start) return;
    want = { width: start.w + e.clientX - start.x, height: start.h + e.clientY - start.y };
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; send(); });
  });
  const end = () => {
    if (!start) return;
    start = null; resizing = false; document.body.classList.remove("resizing");
    if (want) send(true);
    want = null;
    if (!document.querySelector(".interactive:hover, #answer:hover") && !chatOpen()) overlay.setClickThrough(true);
  };
  grip.addEventListener("pointerup", end);
  grip.addEventListener("pointercancel", end);
}

// ================= status =================
const k = a => prettyAccelerator(S.shortcuts[a]);
function showStatus() {
  $("priv").textContent = S.hiddenFromCapture ? "Hidden" : "VISIBLE";
  $("priv").className = "pill " + (S.hiddenFromCapture ? "on" : "off");
  $("priv").title = (S.hiddenFromCapture ? "Hidden from screen share and recordings" : "Visible in screen share") + ` (${k("hidden")})`;
  const model = S.provider === "ollama" ? S.ollamaModel : S.provider === "claude" ? S.claudeModel
    : S.cloudPreset === "overlay" ? "Overlay cloud" : (S.cloudModel || "Pick a model");
  $("who").textContent = model;
  // No hints line: each button's shortcut shows when you hover it.
  $("askBtn").title = `Answer the last question (${k("answer")})`;
  $("shotBtn").title = `Answer from a screenshot of your screen (${k("screenshot")})`;
  $("chat").title = `Type a question (${k("chat")} jumps here)`;
  $("muteBtn").title = `Mute microphone (${k("mute")})`;
}
function setStt(text, cls) {
  const failed = cls === "off";
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  $("stt").textContent = failed ? "Not listening" : cap(text);
  $("stt").className = "pill " + cls;
  $("notice").textContent = failed ? cap(text) : "";
}
setInterval(() => {
  if (document.hidden) return; // nothing to repaint while the popup is hidden
  const s = Math.floor((Date.now() - started) / 1000);
  $("timer").textContent = `● ${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}, 1000);

// ================= listening =================
let live = { contexts: [], streams: [], sockets: [], mic: null, micSink: null };

async function pcmStream(stream, onFrame) {
  // Capture at 16 kHz: Chromium resamples the mic / call audio with a proper filter, which whisper needs
  // (dropping samples by hand aliased the audio and garbled transcripts).
  const ctx = new AudioContext({ sampleRate: 16000 });
  await ctx.audioWorklet.addModule("pcm-worklet.js");
  const node = new AudioWorkletNode(ctx, "pcm-framer");
  node.port.onmessage = e => onFrame(e.data);
  ctx.createMediaStreamSource(stream).connect(node);
  live.contexts.push(ctx);
  return ctx;
}

function speechmaticsSocket(who, jwt) {
  const ws = new WebSocket(`wss://eu2.rt.speechmatics.com/v2?jwt=${encodeURIComponent(jwt)}`);
  ws.binaryType = "arraybuffer";
  ws.onopen = () => ws.send(JSON.stringify({
    message: "StartRecognition",
    audio_format: { type: "raw", encoding: "pcm_s16le", sample_rate: 16000 },
    transcription_config: { language: S.language && S.language !== "auto" ? S.language : "en", enable_partials: false, max_delay: 1 },
  }));
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.message === "AddTranscript" && m.metadata.transcript.trim()) addLine(who, m.metadata.transcript.trim());
    if (m.message === "Error") setStt(`Speechmatics: ${m.reason}`, "off");
  };
  live.sockets.push(ws);
  return frame => ws.readyState === 1 && ws.send(frame);
}

/** Opens the microphone. Muting stops the mic completely (the macOS mic indicator goes off), so unmuting opens it again. */
async function startMic() {
  const mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  live.mic = { stream: mic, ctx: await pcmStream(mic, live.micSink) };
}
function stopMic() {
  live.mic?.stream.getTracks().forEach(t => t.stop());
  live.mic?.ctx.close();
  live.mic = null;
}

let themMissing = false;
async function startListening() {
  if (S.stt === "off") { $("muteBtn").hidden = true; return setStt("listening off · type below", "warn"); }
  let themSink;
  try {
    if (S.stt === "local") {
      const r = await overlay.startLocalStt();
      if (!r.ok) return setStt(r.error, "off");
      live.micSink = f => overlay.sttFrame("me", f);
      themSink = f => overlay.sttFrame("them", f);
    } else {
      const r = await overlay.speechmaticsToken();
      if (!r.ok) return setStt(r.error, "off");
      live.micSink = speechmaticsSocket("me", r.jwt);
      themSink = speechmaticsSocket("them", r.jwt);
    }
    if (!micMuted) await startMic();
  } catch (e) {
    return setStt(`microphone error: ${e.message}. Allow Microphone in the main window (Listening).`, "off");
  }
  // The other side comes through system audio, which needs Screen Recording. If that fails, keep your mic going.
  try {
    const sys = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true }); // main process answers with system audio
    sys.getVideoTracks().forEach(t => t.stop());
    if (!sys.getAudioTracks().length) throw new Error("no system audio");
    live.streams.push(sys);
    await pcmStream(new MediaStream(sys.getAudioTracks()), themSink);
    themMissing = false;
  } catch {
    themMissing = true;
  }
  showListening();
}
function showListening() {
  if (S.stt === "off") return;
  if (themMissing) {
    setStt(micMuted ? "not listening" : "listening to you only", "warn");
    $("notice").textContent = "Can't hear the other side: allow Screen Recording for Overlay (main window → Listening), then restart Overlay. You can still type their question.";
    return;
  }
  setStt(micMuted ? "listening to them only" : "listening", micMuted ? "warn" : "on");
}

async function toggleMute() {
  micMuted = !micMuted;
  $("muteBtn").textContent = micMuted ? "Mic off" : "Mic on";
  $("muteBtn").classList.toggle("muted", micMuted);
  if (micMuted) stopMic(); else if (live.micSink) await startMic().catch(e => setStt(`mic: ${e.message}`, "off"));
  showListening();
}
$("muteBtn").onclick = toggleMute;

overlay.on("stt:text", (who, text) => {
  addLine(who, text);
  if (who === "them") autoAnswer(text);
});

// ================= auto-answer =================
// When they finish a question, answer without waiting for the key. A short pause first: if they keep talking
// (a second sentence of the same question), the timer restarts so the whole question is answered once.
const AUTO_WAIT_MS = 900;
let autoTimer = null;
function autoAnswer(text) {
  if (!S.autoAnswer) return;
  if (autoTimer) clearTimeout(autoTimer); // still talking: wait for the end
  else if (!isQuestion(text)) return;
  autoTimer = setTimeout(() => { autoTimer = null; ask(); }, AUTO_WAIT_MS);
}
function showAuto() {
  $("autoBtn").classList.toggle("lit", !!S.autoAnswer);
  $("autoBtn").title = S.autoAnswer ? "Auto-answer is on: answers as soon as they ask a question (click to turn off)" : "Auto-answer is off: press the answer key (click to turn on)";
}
$("autoBtn").onclick = async () => { S = await overlay.setSettings({ autoAnswer: !S.autoAnswer }); showAuto(); };
function addLine(who, text) { transcript.push({ who, text }); renderTranscript(); saveSession(); }
function renderTranscript() {
  $("transcript").textContent = transcript.slice(-3).map(t => `${t.who === "me" ? "You" : "Them"}: ${t.text}`).join("\n");
}

// ================= answers =================
function showAnswer(i) {
  if (!answers.length) return;
  idx = Math.max(0, Math.min(answers.length - 1, i));
  const a = answers[idx];
  $("answer").innerHTML = renderMarkdown(a.md);
  $("fixRow").hidden = true;
  const typed = a.question.startsWith("(you typed) ");
  const q = typed ? a.question.slice(12) : /^\((no question yet|screenshot)\)$/.test(a.question) ? "" : a.question;
  $("question").hidden = !q;
  $("question").innerHTML = q ? `<b>${typed ? "You asked" : "Question"}:</b> ${esc(q)}` : "";
  $("question").title = q;
  $("pos").textContent = `${idx + 1}/${answers.length}`;
  $("by").textContent = a.by;
  $("by").title = a.by ? `Answered by ${a.by}` : "";
  $("redo").hidden = !a.by || a === redoing; // only finished answers can be rewritten
}

// A streamed answer arrives a few words at a time (20–50 pieces a second). Re-parsing and re-laying-out the whole
// answer for each piece costs CPU that grows with the answer's length, so draw at most once per frame, at most
// every 60 ms, and not at all while the popup is hidden (requestAnimationFrame doesn't run then; the finished
// answer is drawn by showAnswer).
let drawQueued = false, lastDraw = 0;
function drawLive() {
  if (drawQueued) return;
  drawQueued = true;
  requestAnimationFrame(function frame(now) {
    if (now - lastDraw < 60) return requestAnimationFrame(frame);
    drawQueued = false; lastDraw = now;
    const a = answers[idx];
    if (a !== streaming && a !== redoing) return;
    $("answer").innerHTML = renderMarkdown(a.md);
    $("answer").scrollTop = $("answer").scrollHeight;
  });
}

// ================= rewrite the shown answer: shorter / more detail / simpler / example =================
const REDO_LABEL = { shorter: "shorter", detail: "more detail", simpler: "simpler", example: "with an example" };
let redoing = null;
overlay.on("task:chunk", t => {
  if (!redoing) return;
  redoing.md += t;
  if (answers[idx] === redoing) drawLive();
});
async function redo(style) {
  const base = answers[idx];
  if (!base?.by || redoing) return;
  const question = base.question.replace(/ \((shorter|more detail|simpler|with an example)\)$/, ""); // a rewrite of a rewrite keeps the original question
  const a = { md: "", by: "", question: `${question} (${REDO_LABEL[style]})` };
  answers.push(a); redoing = a; showAnswer(answers.length - 1);
  $("answer").innerHTML = `<p class="muted">Rewriting (${REDO_LABEL[style]})…</p>`;
  const t0 = performance.now();
  const r = await overlay.task({ kind: "rewrite", style, question, answer: base.md });
  redoing = null;
  if (r.ok) { a.md = stripSpeaker(r.text); a.by = `${r.by} · ${REDO_LABEL[style]} · ${((performance.now() - t0) / 1000).toFixed(1)} s`; }
  else a.md = r.cancelled ? a.md || "_(cancelled)_" : `**Couldn't rewrite:** ${r.error}`;
  if (answers[idx] === a) showAnswer(idx);
  saveSession();
}
document.querySelectorAll("#redo button").forEach(b => (b.onclick = () => redo(b.dataset.style)));

let streaming = null, firstAt = 0;
overlay.on("answer:chunk", t => {
  if (!streaming) return;
  if (!firstAt) firstAt = performance.now();
  streaming.md += t;
  if (answers[idx] === streaming) drawLive();
});

/** Small models sometimes start an answer with "Me:" despite the prompt; the label isn't something to say out loud. */
const stripSpeaker = md => md.replace(/^\s*\**\s*(Me|You|Answer)\s*\**\s*:\s*\**\s*/i, ""); // "Me:", "**Me:**", "**Me**:"

async function ask(opts = {}) {
  if (autoTimer) { clearTimeout(autoTimer); autoTimer = null; } // pressed the key: don't answer twice
  // Transcribe whatever was said since the last pause first, so the question just asked is included.
  if (S.stt === "local" && live.contexts.length) await overlay.flushStt();
  const lastThem = [...transcript].reverse().find(t => t.who === "them");
  const typed = opts.typed || "";
  const a = { md: "", by: "", question: typed ? `(you typed) ${typed}` : lastThem?.text ?? (pendingShot ? "(screenshot)" : pageProblem ? `(${pageProblem.source}: ${pageProblem.title})` : "(no question yet)") };
  answers.push(a); streaming = a; showAnswer(answers.length - 1);
  $("answer").innerHTML = `<p class="muted">Thinking${pendingShot ? " (with screenshot)" : ""}…</p>`;
  const shot = pendingShot; pendingShot = null;
  const t0 = performance.now(); firstAt = 0;
  const r = await overlay.ask({ transcript: transcript.slice(-40), screenshot: shot, ...(typed ? { typed } : {}) });
  // Cancelled: by a newer question (or ending). Say so under whatever was already written, so a half answer
  // isn't mistaken for a whole one.
  if (r.cancelled) a.md = a.md.trim() ? `${a.md}\n\n_(stopped: you asked something else)_` : "_(cancelled)_";
  else if (!r.ok && !a.md.trim()) {
    // Nothing came back: don't keep it as an answer in the history, show the error with a way to fix it.
    if (streaming === a) streaming = null;
    answers.splice(answers.indexOf(a), 1);
    idx = answers.length - 1;
    $("pos").textContent = answers.length ? `${idx + 1}/${answers.length}` : "";
    $("by").textContent = ""; $("redo").hidden = true;
    return showError(r.error, opts);
  }
  else if (!r.ok) a.md += `\n\n**Couldn't finish:** ${r.error}`;
  else { a.md = stripSpeaker(a.md); a.by = `${r.by} · first word ${(((firstAt || performance.now()) - t0) / 1000).toFixed(1)} s${r.used?.length ? ` · used ${r.used.join(" + ")}` : ""}`; }
  if (streaming === a) streaming = null;
  if (answers[idx] === a) showAnswer(idx);
  saveSession();
}

const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

/** An answer that failed: the error, plus a button that fixes the usual causes right here. */
function showError(error, opts = {}) {
  $("answer").innerHTML = `<p><b>Couldn't answer:</b> ${esc(error)}</p>`;
  const row = $("fixRow"); row.innerHTML = "";
  const btn = (label, fn) => { const b = document.createElement("button"); b.textContent = label; b.onclick = fn; row.append(b); };
  if (/ollama/i.test(error)) {
    btn("Start Ollama", async e => { e.target.disabled = true; e.target.textContent = "Starting…"; await overlay.startOllama(); $("answer").innerHTML = "<p>Ollama started. Ask again.</p>"; row.hidden = true; });
    btn("Use Overlay cloud (free)", async () => { S = await overlay.setSettings({ provider: "cloud", cloudPreset: "overlay" }); showStatus(); $("answer").innerHTML = "<p>Switched to Overlay cloud. Ask again.</p>"; row.hidden = true; });
  } else if (/sign.in/i.test(error)) {
    btn("Sign in with Google", async () => { await overlay.signIn(); $("answer").innerHTML = "<p>Finish signing in in your browser, then ask again.</p>"; row.hidden = true; });
  }
  btn("Try again", () => ask(opts)); // the same question, typed or heard
  row.hidden = false;
}

async function screenshot() {
  pendingShot = await overlay.screenshot();
  $("answer").innerHTML = pendingShot ? `<p>Screenshot added. Press <b>${k("answer")}</b> to ask.</p>` : `<p class="off">Screenshot failed. Allow Screen Recording in the main window.</p>`;
}

$("prevBtn").onclick = () => showAnswer(idx - 1);
$("nextBtn").onclick = () => showAnswer(idx + 1);
$("askBtn").onclick = ask;
$("shotBtn").onclick = screenshot;
$("copyBtn").onclick = () => { if (answers[idx]) { overlay.copy(answers[idx].md); flash($("copyBtn"), "Copied"); } };
function flash(el, text) { const old = el.textContent; el.textContent = text; setTimeout(() => (el.textContent = old), 1000); }

// ================= session file (written by the main process) =================
function sessionMarkdown() {
  const who = [S.name, S.role && `for ${S.role}`, S.company && `at ${S.company}`].filter(Boolean).join(" ");
  return [`# Interview ${new Date(started).toLocaleString()}`, who && `_${who}_`, "", "## Transcript", "",
    ...transcript.map(t => `- **${t.who === "me" ? "You" : "Them"}:** ${t.text}`), "", "## Answers", "",
    ...answers.flatMap((a, i) => [`### ${i + 1}. ${a.question}`, a.by ? `_${a.by}_` : "", "", a.md, ""])].join("\n");
}
let saveTimer;
// Worth keeping only if something was said or at least one answer came back: an interview whose only "answer"
// was an error (AI offline, say) shouldn't fill Sessions with empty files.
// A partly streamed answer (you ended mid-answer) still counts; only errors and cancellations don't.
const realAnswer = a => !!a.by || (!!a.md.trim() && !/\*\*Couldn't (answer|rewrite):\*\*|^_\(cancelled\)_$/.test(a.md.trim()));
const worthSaving = () => transcript.length > 0 || answers.some(realAnswer);
function saveSession() { clearTimeout(saveTimer); if (worthSaving()) saveTimer = setTimeout(() => overlay.saveSession(sessionMarkdown()), 300); }

// ================= minimize and end =================
let collapsed = false;
$("collapseBtn").onclick = () => {
  collapsed = !collapsed;
  document.body.classList.toggle("collapsed", collapsed);
  $("collapseBtn").textContent = collapsed ? "+" : "–";
  $("collapseBtn").title = collapsed ? "Expand" : "Minimize";
  overlay.collapse(collapsed);
};

async function finish() {
  clearTimeout(saveTimer);
  if (worthSaving()) await overlay.saveSession(sessionMarkdown());
  await overlay.endInterview();
}
// Two clicks so a stray click doesn't end the interview.
let confirmTimer;
$("endBtn").onclick = () => {
  if ($("endBtn").classList.contains("confirm")) return finish();
  $("endBtn").classList.add("confirm"); $("endBtn").textContent = "End?";
  confirmTimer = setTimeout(() => { $("endBtn").classList.remove("confirm"); $("endBtn").textContent = "✕"; }, 3000);
};
overlay.on("request-end", finish);

// ================= ask bar: type a question =================
// The popup never takes keyboard focus from your meeting app, until you click the bar (or press the type key).
// After you send, or press Esc, focus goes back to the app you were in.
const chatOpen = () => document.activeElement === $("chat");
function openChat() {
  if (collapsed) $("collapseBtn").click();
  overlay.setClickThrough(false);
  overlay.setFocusable(true).then(() => $("chat").focus());
}
function closeChat() {
  $("chat").blur();
  overlay.setFocusable(false);
  // Still pointing at a button (e.g. you clicked "ask"): keep taking clicks; otherwise let them through again.
  if (!document.querySelector(".interactive:hover, #answer:hover")) overlay.setClickThrough(true);
}
// Clicked back into the meeting app: give everything back.
window.addEventListener("blur", () => { if (chatOpen()) closeChat(); });
function sendChat() {
  const q = $("chat").value.trim().slice(0, $("chat").maxLength); // the cap holds even for text set by code
  if (!q) { $("chat").value = ""; return; } // nothing but spaces: clear them, keep the bar open
  $("chat").value = ""; $("chatLimit").hidden = true;
  closeChat();
  ask({ typed: q }); // your own question to the assistant, not a line from the interviewer
}
// A window that can't take focus ignores the click, so ask for focus on the press itself.
$("chat").addEventListener("mousedown", e => { if (!chatOpen()) { e.preventDefault(); openChat(); } });
$("askRow").addEventListener("submit", e => { e.preventDefault(); sendChat(); });
$("chat").addEventListener("keydown", e => { if (e.key === "Escape") { $("chat").value = ""; $("chatLimit").hidden = true; closeChat(); } });
// The bar stops at 2,000 characters (more than that only confuses the AI): say so instead of cutting silently.
$("chat").addEventListener("input", () => { $("chatLimit").hidden = $("chat").value.length < $("chat").maxLength; });

// ================= hotkeys from main =================
overlay.on("hotkey", name => {
  if (name === "answer") { if (collapsed) $("collapseBtn").click(); ask(); }
  if (name === "screenshot") screenshot();
  if (name === "chat") openChat();
  if (name === "prev") showAnswer(idx - 1);
  if (name === "next") showAnswer(idx + 1);
  if (name === "mute") toggleMute();
});
overlay.on("settings-changed", s => { S = s; showStatus(); showAuto(); });

// ================= question from the browser extension =================
let pageProblem = null;
function showPage(p) {
  pageProblem = p;
  $("pageBtn").hidden = !p;
  if (p) $("pageBtn").textContent = `📄 ${p.source}: ${p.title}`;
}
overlay.on("browser-problem", showPage);
$("pageBtn").onclick = () => overlay.bridgeClear();

// ================= start =================
(async () => {
  const info = await overlay.getSettings();
  S = info.settings;
  started = info.interview?.started ?? Date.now();
  showStatus(); showAuto();
  $("noResume").hidden = !!S.resume?.trim();
  overlay.bridgeCurrent().then(showPage);
  $("answer").innerHTML = `<p class="muted">${S.autoAnswer ? "Answers appear here as soon as they ask a question." : `Press <b>Answer</b> (${k("answer")}) after they ask a question.`} Or type your own question in the bar below.</p>`;
  startListening();
})();
