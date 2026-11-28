// `overlay` is the global exposed by preload.ts; renderMarkdown comes from markdown.js.
const $ = id => document.getElementById(id);
let S = null;              // current settings
let transcript = [];       // { who: "me" | "them", text }
let answers = [];          // { md, by, question }
let idx = -1;              // which answer is on screen
let pendingShot = null;
let paused = false;
let sessionName = newSessionName();

// ================= views: main (click-through) · setup · settings (take the mouse and keyboard) =================
let view = "main";
function showView(name) {
  view = name;
  for (const v of ["main", "setup", "settings"]) $(v).hidden = v !== name;
  const interactive = name !== "main";
  overlay.setClickThrough(!interactive);
  overlay.setFocusable(interactive);
}

// Only controls take the mouse on the main view; everything else passes clicks through.
for (const el of document.querySelectorAll(".interactive, #answer")) {
  el.addEventListener("mouseenter", () => overlay.setClickThrough(false));
  el.addEventListener("mouseleave", () => { if (!chatOpen() && view === "main") overlay.setClickThrough(true); });
}

// ================= status pills =================
function showStatus() {
  $("priv").textContent = S.hiddenFromCapture ? "hidden" : "VISIBLE";
  $("priv").title = (S.hiddenFromCapture ? "Hidden from screen share and recordings" : "Visible in screen share") + ` (${prettyAccelerator(S.shortcuts.hidden)})`;
  $("priv").className = "pill " + (S.hiddenFromCapture ? "on" : "off");
  const model = S.provider === "ollama" ? S.ollamaModel : S.provider === "claude" ? S.claudeModel : (S.cloudModel || "pick a model");
  $("who").textContent = `${{ ollama: "Ollama", claude: "Claude", cloud: "Cloud" }[S.provider]} · ${model}`;
  const k = a => prettyAccelerator(S.shortcuts[a]);
  $("hint").textContent = `${k("answer")} answer · ${k("screenshot")} screenshot · ${k("chat")} type · ${k("toggle")} show/hide · ${k("hidden")} hidden on/off · ${k("settings")} settings`;
}
// Short label in the pill; a failure's full explanation goes in the notice line under the bar.
function setStt(text, cls) {
  const failed = cls === "off";
  $("stt").textContent = failed ? "not listening" : text;
  $("stt").className = "pill " + cls;
  $("notice").textContent = failed ? text : "";
}

// ================= listening =================
let live = { contexts: [], streams: [], sockets: [] };

async function pcmStream(stream, onFrame) {
  const ctx = new AudioContext();
  await ctx.audioWorklet.addModule("pcm-worklet.js");
  const node = new AudioWorkletNode(ctx, "pcm-framer");
  node.port.onmessage = e => { if (!paused) onFrame(e.data); };
  ctx.createMediaStreamSource(stream).connect(node);
  live.contexts.push(ctx);
}

async function getAudio() {
  const mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  const sys = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true }); // main process answers with loopback audio
  sys.getVideoTracks().forEach(t => t.stop());
  live.streams.push(mic, sys);
  return { mic, them: new MediaStream(sys.getAudioTracks()) };
}

function speechmaticsSocket(who, jwt) {
  const ws = new WebSocket(`wss://eu2.rt.speechmatics.com/v2?jwt=${encodeURIComponent(jwt)}`);
  ws.binaryType = "arraybuffer";
  ws.onopen = () => ws.send(JSON.stringify({
    message: "StartRecognition",
    audio_format: { type: "raw", encoding: "pcm_s16le", sample_rate: 16000 },
    transcription_config: { language: "en", enable_partials: false, max_delay: 1 },
  }));
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.message === "AddTranscript" && m.metadata.transcript.trim()) addLine(who, m.metadata.transcript.trim());
    if (m.message === "Error") setStt(`Speechmatics: ${m.reason}`, "off");
  };
  live.sockets.push(ws);
  return frame => ws.readyState === 1 && ws.send(frame);
}

async function stopListening() {
  live.sockets.forEach(ws => ws.close());
  live.streams.forEach(s => s.getTracks().forEach(t => t.stop()));
  await Promise.all(live.contexts.map(c => c.close()));
  live = { contexts: [], streams: [], sockets: [] };
  await overlay.stopLocalStt();
}

async function startListening() {
  await stopListening();
  if (S.stt === "off") return setStt(`listening off · ${prettyAccelerator(S.shortcuts.chat)} to type`, "warn");
  setStt("listening: starting…", "");
  try {
    if (S.stt === "local") {
      const r = await overlay.startLocalStt();
      if (!r.ok) return setStt(r.error, "off");
      const { mic, them } = await getAudio();
      await pcmStream(mic, f => overlay.sttFrame("me", f));
      await pcmStream(them, f => overlay.sttFrame("them", f));
    } else {
      const r = await overlay.speechmaticsToken();
      if (!r.ok) return setStt(r.error, "off");
      const { mic, them } = await getAudio();
      await pcmStream(mic, speechmaticsSocket("me", r.jwt));
      await pcmStream(them, speechmaticsSocket("them", r.jwt));
    }
    setStt(paused ? "paused" : `listening (${S.stt === "local" ? "local" : "Speechmatics"})`, paused ? "warn" : "on");
  } catch (e) {
    setStt(`audio error: ${e.message}. Check Microphone + Screen Recording permission.`, "off");
  }
}

overlay.on("stt:text", (who, text) => addLine(who, text));

function addLine(who, text) { transcript.push({ who, text }); renderTranscript(); }
function renderTranscript() {
  $("transcript").textContent = transcript.slice(-3).map(t => `${t.who === "me" ? "You" : "Them"}: ${t.text}`).join("\n");
}

$("pauseBtn").onclick = () => {
  paused = !paused;
  $("pauseBtn").textContent = paused ? "resume" : "pause";
  if (S.stt !== "off") setStt(paused ? "paused" : "listening", paused ? "warn" : "on");
};

// ================= answers =================
function showAnswer(i) {
  if (!answers.length) { $("answer").innerHTML = ""; $("pos").textContent = ""; $("by").textContent = ""; return; }
  idx = Math.max(0, Math.min(answers.length - 1, i));
  const a = answers[idx];
  $("answer").innerHTML = renderMarkdown(a.md);
  $("pos").textContent = `${idx + 1}/${answers.length}`;
  $("by").textContent = a.by ? `· ${a.by}` : "";
}

let streaming = null;
let firstChunkHook = null;
overlay.on("answer:chunk", t => {
  if (!streaming) return;
  firstChunkHook?.();
  streaming.md += t;
  if (answers[idx] === streaming) { $("answer").innerHTML = renderMarkdown(streaming.md); $("answer").scrollTop = $("answer").scrollHeight; }
});

async function ask() {
  // Transcribe whatever was said since the last pause first, so the question just asked is included.
  if (S.stt === "local" && live.contexts.length) await overlay.flushStt();
  const lastThem = [...transcript].reverse().find(t => t.who === "them");
  const a = { md: "", by: "", question: lastThem?.text ?? "(screenshot)" };
  answers.push(a); streaming = a; showAnswer(answers.length - 1);
  $("answer").innerHTML = `<p class="muted">Thinking${pendingShot ? " (with screenshot)" : ""}…</p>`;
  const started = performance.now();
  let firstAt = 0;
  const onFirst = () => { if (!firstAt) firstAt = performance.now(); };
  firstChunkHook = onFirst;
  const shot = pendingShot; pendingShot = null;
  const r = await overlay.ask({ transcript: transcript.slice(-40), screenshot: shot });
  if (r.cancelled) { a.md ||= "_(cancelled)_"; }
  else if (!r.ok) a.md += `\n\n**Couldn't answer:** ${r.error}`;
  else a.by = `${r.by} · first word ${(((firstAt || performance.now()) - started) / 1000).toFixed(1)} s`;
  if (streaming === a) streaming = null;
  if (answers[idx] === a) showAnswer(idx);
  saveSession();
}

$("prevBtn").onclick = () => showAnswer(idx - 1);
$("nextBtn").onclick = () => showAnswer(idx + 1);
$("copyBtn").onclick = () => { if (answers[idx]) { overlay.copy(answers[idx].md); flash($("copyBtn"), "copied"); } };
function flash(el, text) { const old = el.textContent; el.textContent = text; setTimeout(() => (el.textContent = old), 1000); }

// ================= sessions (saved to ~/Documents/Overlay Sessions) =================
function newSessionName() { return new Date().toISOString().slice(0, 16).replace("T", " ").replace(":", "-"); }
function saveSession() {
  const md = [`# Overlay session ${sessionName}`, "", "## Transcript", "",
    ...transcript.map(t => `- **${t.who === "me" ? "You" : "Them"}:** ${t.text}`), "", "## Answers", "",
    ...answers.flatMap((a, i) => [`### ${i + 1}. ${a.question}`, a.by ? `_${a.by}_` : "", "", a.md, ""])].join("\n");
  overlay.saveSession(sessionName, md);
}
function newSession() {
  transcript = []; answers = []; idx = -1; pendingShot = null; sessionName = newSessionName();
  renderTranscript(); showAnswer(0);
  $("answer").innerHTML = `<p class="muted">New session started.</p>`;
}

// ================= typed chat =================
const chatOpen = () => $("chat").style.display === "block";
function openChat() {
  $("chat").style.display = "block";
  overlay.setClickThrough(false);
  overlay.setFocusable(true).then(() => $("chat").focus());
}
function closeChat() {
  $("chat").style.display = "none"; $("chat").value = "";
  overlay.setFocusable(false); overlay.setClickThrough(true);
}
$("chat").addEventListener("keydown", e => {
  if (e.key === "Escape") closeChat();
  if (e.key === "Enter" && $("chat").value.trim()) { addLine("them", $("chat").value.trim()); closeChat(); ask(); }
});

// ================= hotkeys from main =================
overlay.on("hotkey", async name => {
  if (name === "answer") ask();
  if (name === "chat") openChat();
  if (name === "prev") showAnswer(idx - 1);
  if (name === "next") showAnswer(idx + 1);
  if (name === "new-session") newSession();
  if (name === "screenshot") {
    pendingShot = await overlay.screenshot();
    $("answer").innerHTML = pendingShot ? `<p>Screenshot added. Press <b>${prettyAccelerator(S.shortcuts.answer)}</b> to ask.</p>` : `<p class="off">Screenshot failed. Allow Screen Recording in System Settings.</p>`;
  }
});

// ================= settings view =================
let info = null;
async function openSettings() {
  info = await overlay.getSettings();
  S = info.settings;
  showView("settings");
  fillSettings();
  renderShortcutList(); // setup.js
}
const closeSettings = () => showView("main");

async function fillSettings() {
  document.querySelector(`input[name=provider][value=${S.provider}]`).checked = true;
  document.querySelector(`input[name=stt][value=${S.stt}]`).checked = true;
  for (const id of ["mode", "claudeModel", "resume", "jobDescription", "opacity"]) $(id).value = S[id];
  $("hiddenFromCapture").checked = S.hiddenFromCapture;
  $("showTray").checked = S.showTray;
  $("cloudPreset").innerHTML = Object.entries(info.cloud).map(([k, v]) => `<option value="${k}">${v.name}</option>`).join("");
  $("cloudPreset").value = S.cloudPreset;
  $("anthropicKeyStatus").textContent = info.keys.anthropic ? "Key saved (encrypted in your Keychain)." : "No key saved.";
  const ls = info.localStt;
  $("localSttStatus").innerHTML = ls.ok ? `Local whisper ready.`
    : `Local whisper needs ${!ls.binary ? "whisper-cpp" : "the speech model"}: open <a href="#" id="fixStt">setup</a> to install it with one click.`;
  $("fixStt")?.addEventListener("click", e => { e.preventDefault(); openSetup(); });
  showProviderBoxes();
  await fillOllama();
  await fillCloud();
}

function showProviderBoxes() {
  document.querySelectorAll("[data-for]").forEach(b => (b.hidden = b.dataset.for !== S.provider));
  document.querySelectorAll("[data-stt]").forEach(b => (b.hidden = b.dataset.stt !== S.stt));
}

async function fillOllama() {
  const r = await overlay.ollamaModels();
  $("ollamaStatus").innerHTML = r.ok ? `Ollama is running · ${r.models.length} model(s) installed`
    : `<span class="off">Ollama isn't running.</span> Open the Ollama app, then reopen settings.`;
  const opts = (list, sel) => list.map(m => `<option ${m.name === sel ? "selected" : ""}>${m.name}</option>`).join("") || "<option value=''>none installed</option>";
  $("ollamaModel").innerHTML = opts(r.models, S.ollamaModel);
  $("ollamaVisionModel").innerHTML = opts(r.models.filter(m => m.vision), S.ollamaVisionModel);
  // If the saved model isn't installed, use the first one so answers still work.
  if (r.models.length && !r.models.some(m => m.name === S.ollamaModel)) await set({ ollamaModel: r.models[0].name });
}

async function fillCloud() {
  const preset = S.cloudPreset;
  $("cloudKeyStatus").textContent = info.keys[preset] ? "Key saved (encrypted in your Keychain)." : `No ${info.cloud[preset].name} key saved.`;
  $("cloudModel").innerHTML = "";
  if (!info.keys[preset]) { $("cloudModelStatus").textContent = "Save a key to load the model list."; return; }
  $("cloudModelStatus").textContent = "Loading models…";
  const r = await overlay.cloudModels(preset);
  if (!r.ok) { $("cloudModelStatus").textContent = r.error; return; }
  const list = preset === "openrouter" ? r.models.filter(m => m.endsWith(":free")) : r.models; // OpenRouter: show the free ones
  $("cloudModel").innerHTML = `<option value="">choose…</option>` + list.map(m => `<option ${m === S.cloudModel ? "selected" : ""}>${m}</option>`).join("");
  $("cloudModelStatus").textContent = `${list.length} models${preset === "openrouter" ? " (free only)" : ""}.`;
}

async function set(patch) { S = await overlay.setSettings(patch); showStatus(); }
async function saveKey(name, inputId) {
  const v = $(inputId).value; if (!v.trim()) return;
  info.keys = await overlay.setKey(name, v); $(inputId).value = "";
  fillSettings();
}

document.querySelectorAll("input[name=provider]").forEach(r => r.onchange = async () => { await set({ provider: r.value }); showProviderBoxes(); });
document.querySelectorAll("input[name=stt]").forEach(r => r.onchange = async () => { await set({ stt: r.value }); showProviderBoxes(); startListening(); });
for (const id of ["mode", "claudeModel", "ollamaModel", "ollamaVisionModel", "cloudModel"]) $(id).onchange = () => set({ [id]: $(id).value });
for (const id of ["resume", "jobDescription"]) $(id).onchange = () => set({ [id]: $(id).value });
$("cloudPreset").onchange = async () => { await set({ cloudPreset: $("cloudPreset").value, cloudModel: "" }); fillCloud(); };
$("opacity").oninput = () => set({ opacity: Number($("opacity").value) });
$("hiddenFromCapture").onchange = () => set({ hiddenFromCapture: $("hiddenFromCapture").checked });
$("showTray").onchange = () => set({ showTray: $("showTray").checked });
$("anthropicKeySave").onclick = () => saveKey("anthropic", "anthropicKey");
$("cloudKeySave").onclick = () => saveKey(S.cloudPreset, "cloudKey");
$("speechmaticsKeySave").onclick = () => saveKey("speechmatics", "speechmaticsKey");
$("cloudKeyLink").onclick = e => { e.preventDefault(); overlay.openUrl(info.cloud[S.cloudPreset].keyUrl); };
document.querySelectorAll("a[data-url]").forEach(a => a.onclick = e => { e.preventDefault(); overlay.openUrl(a.dataset.url); });
$("doneBtn").onclick = closeSettings;
$("settingsBtn").onclick = openSettings;
$("quitBtn").onclick = () => overlay.quit();
document.addEventListener("keydown", e => { if (e.key === "Escape" && view === "settings" && !recording) closeSettings(); });
overlay.on("open-settings", openSettings);
overlay.on("settings-changed", s => { S = s; showStatus(); });

// ================= start =================
(async () => {
  info = await overlay.getSettings();
  S = info.settings;
  showStatus();
  const k = a => prettyAccelerator(S.shortcuts[a]);
  $("answer").innerHTML = `<p class="muted">Press <b>${k("answer")}</b> to answer what was just said, <b>${k("screenshot")}</b> to add a screenshot, <b>${k("chat")}</b> to type.</p>`;
  if (S.setupDone) startListening(); // during first-run setup, listening starts when setup finishes
})();
