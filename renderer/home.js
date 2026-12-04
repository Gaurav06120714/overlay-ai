// The main app window. `overlay` is the global from preload.ts. It opens the microphone only on the Practice
// page while "answer out loud" is on (practice.js).
const $ = id => document.getElementById(id);
const $$ = sel => document.querySelectorAll(sel);
let info = null, S = null;
const GB = 1024 ** 3;

async function refreshInfo() { info = await overlay.getSettings(); S = info.settings; }
async function set(patch) { S = await overlay.setSettings(patch); }
const debounce = (fn, ms = 400) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

// ================= navigation =================
let page = "interview";
function go(name) {
  if (name !== "practice") stopRecording(); // practice.js: the mic never stays on behind another page
  page = name;
  $$("nav a").forEach(a => a.classList.toggle("active", a.dataset.page === name));
  $$("main > section").forEach(s => (s.hidden = s.id !== `page-${name}`));
  ({ interview: renderInterview, practice: renderPractice, models: renderModels, listening: renderListening, shortcuts: renderShortcuts, sessions: renderSessions, general: renderGeneral })[name]();
}
$$("nav a").forEach(a => (a.onclick = () => go(a.dataset.page)));
document.addEventListener("click", e => {
  const a = e.target.closest("a[data-url]");
  if (a) { e.preventDefault(); overlay.openUrl(a.dataset.url); }
  const g = e.target.closest("a[data-go]");
  if (g) { e.preventDefault(); go(g.dataset.go); }
});

// ================= Interview page =================
for (const id of ["name", "role", "company", "resume", "jobDescription"]) $(id).oninput = debounce(() => set({ [id]: $(id).value }).then(renderChecks));

// The AI reads only the first part of a long resume / job post (MAX_RESUME / MAX_JOB in electron/ai.ts): say so.
const LIMITS = { resume: 12000, jobDescription: 6000 };
function showLengthHints() {
  for (const [id, max] of Object.entries(LIMITS)) {
    const n = $(id).value.trim().length, el = $(`${id}Len`);
    el.hidden = n <= max;
    if (n > max) el.textContent = `This is ${n.toLocaleString()} characters; answers use the first ${max.toLocaleString()}. Keep the parts that matter most near the top.`;
  }
}
for (const id of Object.keys(LIMITS)) $(id).addEventListener("input", showLengthHints);
$("mode").onchange = () => set({ mode: $("mode").value });
$("autoAnswer").onchange = () => set({ autoAnswer: $("autoAnswer").checked });

async function renderInterview() {
  await refreshInfo();
  for (const id of ["name", "role", "company", "resume", "jobDescription", "mode"]) if (document.activeElement !== $(id)) $(id).value = S[id];
  showLengthHints();
  $("autoAnswer").checked = S.autoAnswer;
  if (!prepRunning) showPrep(S.prep);
  showResumeInfo();
  renderChecks();
  $("startHint").innerHTML = `Show / hide the popup any time with <b>${prettyAccelerator(S.shortcuts.toggle)}</b>.`;
}

function showResumeInfo() {
  const words = S.resume.trim() ? S.resume.trim().split(/\s+/).length : 0;
  $("resumeInfo").innerHTML = words ? `<span class="on">✓</span> ${esc(S.resumeFile || "Pasted resume")} · ${words} words read. You can edit the text below.` : "";
}

async function loadResume(promise) {
  $("dropText").innerHTML = "Reading…";
  const r = await promise;
  $("dropText").innerHTML = `Drop your resume here<br><span class="muted">PDF, Word, RTF or text</span>`;
  if (r.cancelled) return;
  if (!r.ok) { $("resumeInfo").innerHTML = `<span class="off">${esc(r.error)}</span>`; return; }
  S = r.settings;
  $("resume").value = S.resume;
  showLengthHints();
  showResumeInfo();
  renderChecks();
}
$("pickResume").onclick = () => loadResume(overlay.pickResume());
const drop = $("drop");
drop.ondragover = e => { e.preventDefault(); drop.classList.add("over"); };
drop.ondragleave = () => drop.classList.remove("over");
drop.ondrop = e => {
  e.preventDefault(); drop.classList.remove("over");
  const f = e.dataTransfer.files[0];
  if (f) loadResume(overlay.readResumeFile(f));
};
document.addEventListener("dragover", e => e.preventDefault()); // don't navigate away when a file misses the box
document.addEventListener("drop", e => e.preventDefault());

/** The "Ready?" list: what works, what's missing, and a link to fix it. */
async function renderChecks() {
  const [ol, perms, known] = await Promise.all([overlay.ollamaStatus(), overlay.permissions(), overlay.knownShortcuts()]);
  const models = ol.running ? (await overlay.ollamaModels()).models : [];
  const checks = [];
  const add = (state, what, fix = "") => checks.push(`<div class="check"><span class="dot ${state}"></span><span class="what">${what}</span>${fix}</div>`);
  const fix = (pageName, label = "Fix") => `<a href="#" data-go="${pageName}">${label[0].toUpperCase() + label.slice(1)}</a>`;

  // Ollama not ready: the free, no-setup Overlay cloud is one click away.
  const useCloud = `<button class="useOverlayCloud">Use Overlay cloud (free)</button>`;
  if (S.provider === "ollama") {
    if (!ol.installed) add("off", "Ollama isn't installed", fix("models", "Install") + useCloud);
    else if (!ol.running) add("warn", "Ollama is installed but not running", `<button id="startOllamaCheck">Start it</button>` + useCloud);
    else if (!models.some(m => m.name === S.ollamaModel)) add("off", `Model <code>${esc(S.ollamaModel)}</code> isn't downloaded`, fix("models", "Download one") + useCloud);
    else add("on", `AI: Ollama · <code>${esc(S.ollamaModel)}</code> (free, on this Mac)`);
  } else if (S.provider === "cloud") {
    const p = info.cloud[S.cloudPreset];
    if (S.cloudPreset === "overlay") add(S.account ? "on" : "off", S.account ? `AI: ${p.name} (no key needed)` : `${p.name} needs you to sign in`, S.account ? "" : `<button id="signInCheck" class="primary">Sign in with Google</button>`);
    else add(info.keys[S.cloudPreset] && S.cloudModel ? "on" : "off", info.keys[S.cloudPreset] && S.cloudModel ? `AI: ${p.name} · <code>${esc(S.cloudModel)}</code>` : `${p.name} needs a key and a model`, fix("models"));
  } else add(info.keys.anthropic ? "on" : "off", info.keys.anthropic ? `AI: Claude · <code>${esc(S.claudeModel)}</code>` : "Claude needs an API key", fix("models"));

  const langName = S.language !== "en" ? ` · ${esc(info.languages[S.language] ?? S.language)}` : "";
  if (S.stt === "local") add(info.localStt.ok ? "on" : "off", info.localStt.ok ? `Listening: local whisper (free, on this Mac)${langName}` : info.localStt.multilingual ? "Other languages need the multilingual speech model" : "Local listening isn't set up", fix("listening", info.localStt.multilingual && info.localStt.binary ? "download" : "set up"));
  else if (S.stt === "speechmatics") add(info.keys.speechmatics ? "on" : "off", info.keys.speechmatics ? "Listening: Speechmatics" : "Speechmatics needs a key", fix("listening"));
  else add("warn", "Listening is off: you'll type questions", fix("listening", "change"));

  // The "allow" link only when there's something to allow.
  add(perms.microphone === "granted" ? "on" : "warn", perms.microphone === "granted" ? "Microphone allowed" : "Microphone permission not given yet", perms.microphone === "granted" ? "" : fix("listening", "allow"));
  add(perms.screen === "granted" ? "on" : "warn", perms.screen === "granted" ? "Screen Recording allowed (hears the interviewer, reads screenshots)" : "Screen Recording not allowed: Overlay can't hear the interviewer or take screenshots", perms.screen === "granted" ? "" : fix("listening", "allow"));
  add(S.resume.trim() ? "on" : "warn", S.resume.trim() ? "Resume added" : "No resume yet (optional, but answers get much better with it)");
  const clash = known[canonicalAccel(S.shortcuts.toggle)];
  add(clash ? "warn" : "on", clash ? `${prettyAccelerator(S.shortcuts.toggle)} is also used by ${esc(clash)}` : `Show / hide shortcut: ${prettyAccelerator(S.shortcuts.toggle)}`, clash ? fix("shortcuts", "change") : "");
  add(S.hiddenFromCapture ? "on" : "warn", S.hiddenFromCapture ? "Hidden from screen share" : "Overlay is VISIBLE in screen share", S.hiddenFromCapture ? "" : fix("general", "turn on"));

  $("checks").innerHTML = checks.join("");
  $("startOllamaCheck")?.addEventListener("click", async e => { e.target.disabled = true; e.target.textContent = "Starting…"; await overlay.startOllama(); renderChecks(); });
  $$("#checks .useOverlayCloud").forEach(b => (b.onclick = async () => { await chooseAi("overlay"); renderChecks(); }));
  $("signInCheck")?.addEventListener("click", () => startSignIn($("startHint")));
}

/** Same normalisation as the main process uses for conflicts. */
function canonicalAccel(a) {
  if (!a) return "";
  const parts = a.split("+"); const key = parts.pop().toUpperCase().replace(/^RETURN$/, "ENTER");
  const map = { CommandOrControl: "Command", CmdOrCtrl: "Command", Cmd: "Command", Meta: "Command", Ctrl: "Control", Option: "Alt" };
  const mods = new Set(parts.map(m => map[m] ?? m));
  return [...["Command", "Control", "Alt", "Shift"].filter(m => mods.has(m)), key].join("+");
}

$("startBtn").onclick = () => overlay.startInterview();

// ================= AI tasks (likely questions, practice) =================
let taskListener = null;
overlay.on("task:chunk", t => taskListener?.(t));
/** Runs a prep / practice task, streaming its text to onText. Resolves with { ok, text, by } or { ok:false, error }. */
async function runTask(task, onText) {
  let text = "";
  taskListener = t => { text += t; onText(text); };
  const r = await overlay.task(task);
  taskListener = null;
  return r;
}

let prepRunning = false;
function showPrep(md) {
  $("prepView").innerHTML = md ? renderMarkdown(md) : "";
  $("prepBtn").textContent = md ? "Predict again" : "Predict my questions";
  $("prepPractice").hidden = !prepQuestions(md).length;
}
$("prepBtn").onclick = async () => {
  prepRunning = true; $("prepBtn").disabled = true;
  $("prepState").textContent = "Reading your resume and the job…";
  const r = await runTask({ kind: "prep" }, showPrep);
  prepRunning = false; $("prepBtn").disabled = false;
  if (r.ok) { S.prep = r.text; showPrep(r.text); }
  $("prepState").textContent = r.ok ? `✓ ${prepQuestions(r.text).length} questions · ${r.by}` : r.cancelled ? "" : r.error;
};
$("prepPractice").onclick = () => { go("practice"); $("practiceStart").click(); };

// ================= AI models page =================
const RECOMMENDED = [
  { name: "qwen2.5:7b", gb: 4.7, note: "best all-round interview answers (recommended) · 16 GB Macs" },
  { name: "qwen2.5-coder:7b", gb: 4.7, note: "coding only: invents details in other answers" },
  { name: "llama3.1:8b", gb: 4.9, note: "good all-rounder · 16 GB Macs" },
  { name: "qwen2.5:3b", gb: 1.9, note: "fast and small · 8 GB Macs" },
  { name: "gemma3:4b", gb: 3.3, note: "reads screenshots (vision)" },
];

// "Overlay cloud" is its own choice on the page, stored as the cloud provider's "overlay" service.
const aiChoice = () => (S.provider === "cloud" && S.cloudPreset === "overlay" ? "overlay" : S.provider);
async function chooseAi(v) {
  if (v === "overlay") await set({ provider: "cloud", cloudPreset: "overlay" });
  else if (v === "cloud") await set({ provider: "cloud", ...(S.cloudPreset === "overlay" ? { cloudPreset: "gemini", cloudModel: "" } : {}) });
  else await set({ provider: v });
}
$$("input[name=provider]").forEach(r => (r.onchange = async () => { await chooseAi(r.value); renderModels(); }));
$("claudeModel").onchange = () => set({ claudeModel: $("claudeModel").value });
$("cloudPreset").onchange = async () => { await set({ cloudPreset: $("cloudPreset").value, cloudModel: "" }); renderCloud(); };
$("cloudModel").onchange = () => set({ cloudModel: $("cloudModel").value });
$("cloudKeyLink").onclick = e => { e.preventDefault(); overlay.openUrl(info.cloud[S.cloudPreset].keyUrl); };

async function saveKey(name, inputId) {
  const v = $(inputId).value;
  if (!v.trim()) return;
  info.keys = await overlay.setKey(name, v);
  $(inputId).value = "";
}
$("anthropicKeySave").onclick = async () => { await saveKey("anthropic", "anthropicKey"); renderModels(); };
$("cloudKeySave").onclick = async () => { await saveKey(S.cloudPreset, "cloudKey"); renderCloud(); };
$("speechmaticsKeySave").onclick = async () => { await saveKey("speechmatics", "speechmaticsKey"); renderListening(); };

async function renderModels() {
  await refreshInfo();
  const choice = aiChoice();
  document.querySelector(`input[name=provider][value=${choice}]`).checked = true;
  $$("[data-for]").forEach(c => (c.hidden = c.dataset.for !== choice));
  $("claudeModel").value = S.claudeModel;
  $("anthropicKeyStatus").textContent = info.keys.anthropic ? "Key saved (encrypted in your Keychain)." : "No key saved.";
  if (choice === "ollama") renderOllama();
  if (choice === "cloud") renderCloud();
  if (choice === "overlay") {
    $("overlayCloudStatus").innerHTML = S.account
      ? `<span class="on">✓ Ready.</span> Uses your Overlay account (${esc(S.account.email || S.account.name)}). No key needed.`
      : `<span class="warn">Sign in to use it.</span> <button id="overlaySignIn" class="primary">Sign in with Google</button>`;
    $("overlaySignIn")?.addEventListener("click", () => startSignIn($("overlayCloudStatus")));
  }
}

async function renderOllama() {
  const st = await overlay.ollamaStatus();
  const acts = $("ollamaActions"); acts.innerHTML = "";
  const btn = (label, fn, cls = "") => { const b = document.createElement("button"); b.textContent = label; b.className = cls; b.onclick = fn; acts.append(b); return b; };
  if (!st.installed) {
    $("ollamaState").innerHTML = `<span class="off">Ollama isn't installed.</span> It's free and runs AI models on your Mac.`;
    if (st.brew) btn("Install Ollama", installOllama, "primary");
    btn("Download from ollama.com", () => overlay.openUrl("https://ollama.com/download"));
  } else if (!st.running) {
    $("ollamaState").innerHTML = `<span class="warn">Ollama is installed but not running.</span>`;
    btn("Start Ollama", async e => { e.target.disabled = true; e.target.textContent = "Starting…"; await overlay.startOllama(); renderOllama(); }, "primary");
  } else $("ollamaState").innerHTML = `<span class="on">✓ Ollama is running.</span>`;

  $("diskFree").textContent = `· ${(st.freeBytes / GB).toFixed(1)} GB free on this Mac`;
  const r = st.running ? await overlay.ollamaModels() : { models: [] };
  $("ollamaInstalled").innerHTML = r.models.length ? "" : `<p class="muted">${st.running ? "None yet. Download one below." : "Start Ollama to see your models."}</p>`;
  for (const m of r.models) {
    const row = document.createElement("div");
    row.className = "model";
    const isAns = m.name === S.ollamaModel, isVis = m.name === S.ollamaVisionModel;
    row.innerHTML = `<span class="name"><code>${esc(m.name)}</code> <span class="muted">${(m.size / GB).toFixed(1)} GB</span>${m.vision ? '<span class="tag">vision</span>' : ""}${isAns ? '<span class="tag use">answers</span>' : ""}${isVis ? '<span class="tag use">screenshots</span>' : ""}</span>`;
    const mk = (label, fn, cls = "") => { const b = document.createElement("button"); b.textContent = label; b.className = cls; b.onclick = fn; row.append(b); };
    if (!isAns) mk("Use for answers", async () => { await set({ ollamaModel: m.name }); renderOllama(); });
    if (m.vision && !isVis) mk("Use for screenshots", async () => { await set({ ollamaVisionModel: m.name }); renderOllama(); });
    mk("Delete", async e => {
      if (e.target.textContent !== "Sure?") { e.target.textContent = "Sure?"; setTimeout(() => (e.target.textContent = "Delete"), 3000); return; }
      const d = await overlay.deleteModel(m.name);
      if (!d.ok) $("ollamaLog").textContent = d.error;
      renderOllama();
    }, "danger");
    $("ollamaInstalled").append(row);
  }

  $("ollamaRecommended").innerHTML = st.running ? "" : `<p class="muted">${st.installed ? "Start Ollama" : "Install Ollama"} first, then you can download these.</p>`;
  for (const rec of RECOMMENDED.filter(x => !r.models.some(m => m.name === x.name))) {
    const row = document.createElement("div");
    row.className = "model";
    const fits = st.freeBytes / GB > rec.gb + 1; // keep 1 GB spare so the Mac doesn't run out of room
    row.innerHTML = `<span class="name"><code>${rec.name}</code> <span class="muted">${rec.gb} GB · ${rec.note}</span>${fits ? "" : ' <span class="off">· not enough free disk</span>'}</span>`;
    const b = document.createElement("button");
    b.textContent = "Download"; b.disabled = !st.running || !fits;
    if (b.disabled) b.title = !st.running ? "Start Ollama first" : "Not enough free disk space";
    b.onclick = () => pull(rec.name);
    row.append(b);
    $("ollamaRecommended").append(row);
  }
}

async function installOllama() {
  $$("#ollamaActions button").forEach(b => (b.disabled = true));
  $("ollamaLog").textContent = "Installing with Homebrew… this takes a minute or two.";
  const r = await overlay.installOllama();
  $("ollamaLog").textContent = r.ok ? "" : r.error;
  renderOllama();
}

async function pull(model) {
  $$("#ollamaRecommended button").forEach(b => (b.disabled = true));
  $("ollamaProgress").hidden = false;
  const r = await overlay.pullModel(model);
  $("ollamaProgress").hidden = true;
  $("ollamaLog").textContent = r.ok ? `✓ ${model} downloaded.` : r.error;
  if (r.ok) {
    const installed = (await overlay.ollamaModels()).models;
    const m = installed.find(x => x.name === model);
    if (m?.vision) await set({ ollamaVisionModel: model }); else await set({ ollamaModel: model });
  }
  renderOllama();
}

async function renderCloud() {
  await refreshInfo();
  const preset = S.cloudPreset;
  // Overlay cloud has its own choice on this page, so "Your own key" lists only the key-based services.
  $("cloudPreset").innerHTML = Object.entries(info.cloud).filter(([k]) => k !== "overlay").map(([k, v]) => `<option value="${k}" ${k === preset ? "selected" : ""}>${v.name}</option>`).join("");
  $("cloudKeyStatus").textContent = info.keys[preset] ? "Key saved (encrypted in your Keychain)." : `No ${info.cloud[preset].name} key saved.`;
  $("cloudModel").innerHTML = "";
  if (!info.keys[preset]) { $("cloudModelStatus").textContent = "Save a key to load the model list."; return; }
  $("cloudModelStatus").textContent = "Loading models…";
  const r = await overlay.cloudModels(preset);
  if (!r.ok) { $("cloudModelStatus").textContent = r.error; return; }
  const list = r.models; // already narrowed to chat models (and free ones for OpenRouter) by the main process
  $("cloudModel").innerHTML = `<option value="">choose…</option>` + list.map(m => `<option ${m === S.cloudModel ? "selected" : ""}>${esc(m)}</option>`).join("");
  $("cloudModelStatus").textContent = `${list.length} models${preset === "openrouter" ? " (free ones only)" : ""}.`;
}

// ================= Listening page =================
$$("input[name=stt]").forEach(r => (r.onchange = async () => { await set({ stt: r.value }); renderListening(); }));
$("language").onchange = async () => { await set({ language: $("language").value }); renderListening(); };
$("answerInTheirLanguage").onchange = () => set({ answerInTheirLanguage: $("answerInTheirLanguage").checked });
$("speechQuality").onchange = async () => { await set({ speechQuality: $("speechQuality").value }); renderListening(); };

async function renderListening() {
  await refreshInfo();
  document.querySelector(`input[name=stt][value=${S.stt}]`).checked = true;
  $$("[data-stt]").forEach(c => (c.hidden = c.dataset.stt !== S.stt));
  const st = info.localStt;
  $("whisperState").innerHTML = st.binary ? `<span class="on">✓ installed</span>` : st.brew ? `<span class="warn">not installed</span>` : `<span class="off">needs Homebrew (brew.sh)</span>`;
  $("whisperBtn").hidden = !!st.binary || !st.brew;
  $("modelName").textContent = st.multilingual ? `Multilingual speech model (${S.speechQuality})` : "English speech model";
  $("modelSize").textContent = st.needsMB;
  // A smaller model may already work while the chosen one isn't downloaded yet: say so, and offer the download.
  $("modelState").innerHTML = st.hasChosen ? `<span class="on">✓ downloaded</span>` : st.model ? `<span class="warn">not downloaded · using the smaller one you have for now</span>` : `<span class="warn">not downloaded</span>`;
  $("modelBtn").hidden = !!st.hasChosen;
  $("speechQuality").value = S.speechQuality;
  $("speechQuality").disabled = S.language === "en";
  $("language").innerHTML = Object.entries(info.languages).map(([code, name]) => `<option value="${code}" ${code === S.language ? "selected" : ""}>${esc(name)}</option>`).join("");
  $("answerInTheirLanguage").checked = S.answerInTheirLanguage;
  $("answerInTheirLanguage").disabled = S.language === "en";
  $("speechmaticsKeyStatus").textContent = info.keys.speechmatics ? "Key saved (encrypted in your Keychain)." : "No key saved.";
  showPermissions(info.permissions);
}
$("whisperBtn").onclick = async () => {
  $("whisperBtn").disabled = true;
  $("sttLog").textContent = "Installing with Homebrew… this can take a minute.";
  const r = await overlay.installWhisper();
  $("whisperBtn").disabled = false;
  $("sttLog").textContent = r.ok ? "" : r.error;
  renderListening();
};
$("modelBtn").onclick = async () => {
  $("modelBtn").disabled = true; $("speechProgress").hidden = false;
  const r = await overlay.downloadSpeechModel();
  $("modelBtn").disabled = false; $("speechProgress").hidden = true;
  $("sttLog").textContent = r.ok ? "" : r.error;
  renderListening();
};

function showPermissions(p) {
  const txt = s => s === "granted" ? `<span class="on">✓ allowed</span>` : s === "denied" ? `<span class="off">blocked</span>` : `<span class="warn">not set</span>`;
  $("permMic").innerHTML = txt(p.microphone);
  $("permScreen").innerHTML = txt(p.screen);
  $("permMicBtn").hidden = p.microphone === "granted";
  $("permScreenBtn").hidden = p.screen === "granted";
}
$("permMicBtn").onclick = async () => {
  const p = await overlay.requestPermission("microphone");
  if (p.microphone === "denied") overlay.openUrl("x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone");
  showPermissions(p);
};
$("permScreenBtn").onclick = async () => showPermissions(await overlay.requestPermission("screen"));
$("restartLink").onclick = e => { e.preventDefault(); overlay.restart(); };
setInterval(async () => { if (page === "listening" && document.hasFocus()) showPermissions(await overlay.permissions()); }, 2000);

// ================= Shortcuts page =================
const ACTION_LABELS = {
  answer: "Answer now", screenshot: "Add screenshot", chat: "Type a question", mute: "Microphone on / off",
  hidden: "Hidden from screen share on / off", prev: "Previous answer", next: "Next answer",
};
let recording = false;

function recordShortcut(btn) {
  return new Promise(async resolve => {
    recording = true;
    const label = btn.textContent;
    btn.textContent = "Press keys…"; btn.classList.add("recording");
    await overlay.suspendShortcuts(); // so pressing an existing shortcut doesn't fire it
    const done = acc => {
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("mousedown", onClickAway, true);
      window.removeEventListener("blur", onBlur);
      recording = false;
      btn.classList.remove("recording"); btn.textContent = label;
      resolve(acc); // null = cancelled; the caller re-enables all shortcuts either way
    };
    const onKey = e => {
      e.preventDefault(); e.stopPropagation();
      const acc = toAccelerator(e);
      if (acc === null && e.code !== "Escape") return;
      done(e.code === "Escape" ? null : acc);
    };
    // Clicking elsewhere or leaving the window cancels, so shortcuts are never left switched off.
    const onClickAway = e => { if (e.target !== btn) done(null); };
    const onBlur = () => done(null);
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("mousedown", onClickAway, true);
    window.addEventListener("blur", onBlur);
  });
}

function stateText(i) {
  if (i.status === "duplicate") return `<span class="off">already used for "${esc(ACTION_LABELS[i.conflict] ?? "Show / hide")}": pick other keys</span>`;
  const clash = i.conflict ? ` <span class="warn">also used by ${esc(i.conflict)}</span>` : "";
  return ({ ok: '<span class="on">✓ active</span>', waiting: '<span class="muted">active during interviews</span>', taken: '<span class="off">taken by another app</span>', invalid: '<span class="off">not allowed</span>', off: '<span class="muted">off</span>' })[i.status] + clash;
}

async function renderShortcuts(states) {
  await refreshInfo();
  states ??= await overlay.applyShortcuts();
  const known = await overlay.knownShortcuts();
  $$(".preset").forEach(b => {
    b.classList.toggle("selected", b.dataset.accel === S.shortcuts.toggle);
    const clash = known[canonicalAccel(b.dataset.accel)];
    b.textContent = prettyAccelerator(b.dataset.accel).replace("Space", " Space") + (clash ? ` · used by ${clash}` : "");
  });
  $("toggleState").innerHTML = `Now: <b>${prettyAccelerator(S.shortcuts.toggle)}</b> · ${stateText(states.toggle)} <button id="recordToggle" class="keycap">Record your own</button>`;
  $("recordToggle").onclick = async e => changeShortcut("toggle", e.currentTarget);
  const list = $("shortcutList"); list.innerHTML = "";
  for (const [action, label] of Object.entries(ACTION_LABELS)) {
    const row = document.createElement("div");
    row.className = "sc";
    row.innerHTML = `<span>${label}</span><button class="keycap">${prettyAccelerator(S.shortcuts[action])}</button><span class="state">${stateText(states[action])}</span>`;
    row.querySelector("button").onclick = e => changeShortcut(action, e.currentTarget);
    list.append(row);
  }
}
async function changeShortcut(action, btn) {
  const acc = await recordShortcut(btn);
  renderShortcuts(acc === null ? await overlay.applyShortcuts() : await overlay.setShortcut(action, acc));
}
$$(".preset").forEach(b => (b.onclick = async () => renderShortcuts(await overlay.setShortcut("toggle", b.dataset.accel))));
$("resetShortcuts").onclick = async () => { await set({ shortcuts: info.defaults }); renderShortcuts(); };

// ================= Sessions page =================
let current = null;
let mtimes = {}; // session name → last saved
async function renderSessions(select) {
  const sessions = await overlay.listSessions();
  mtimes = Object.fromEntries(sessions.map(s => [s.name, s.mtime]));
  const list = $("sessionList");
  list.innerHTML = sessions.length ? "" : `<p class="muted" style="padding:8px">No interviews yet.</p>`;
  if (!sessions.length) $("sessionView").innerHTML = `<p class="muted">Your interviews are saved here automatically: the transcript, every answer, and an AI recap. Start one from the Interview page.</p>`;
  for (const s of sessions) {
    const a = document.createElement("a");
    a.innerHTML = `${esc(s.name.replace(/\.md$/, "").replace(/^\d{4}-\d\d-\d\d \d\d-\d\d ?/, "") || "Interview")}<div class="when">${new Date(s.mtime).toLocaleString()}</div>`;
    a.onclick = () => openSession(s.name);
    a.dataset.name = s.name;
    list.append(a);
  }
  if (select || current) openSession(select || current);
}
async function openSession(name) {
  if (name !== current) $("recapState").textContent = ""; // keep "✓ saved" when re-showing the same session
  current = name;
  $$("#sessionList a").forEach(a => a.classList.toggle("active", a.dataset.name === name));
  const md = await overlay.readSession(name);
  if (current !== name) return; // another session was opened meanwhile: don't show this one over it
  if (!md) { $("sessionView").innerHTML = `<p class="muted">This session is gone.</p>`; $("sessionActions").hidden = true; return; }
  $("sessionActions").hidden = false;
  $("sessionView").innerHTML = summaryCard(name, md) + renderMarkdown(md);
  $("practiseCall")?.addEventListener("click", () => { go("practice"); startPractice(callSummary(name, md, mtimes[name]).questions); });
}
/** The after-call card at the top of an interview: length, questions, what to work on, and practising them. */
function summaryCard(name, md) {
  if (/ Practice\b/.test(name.replace(/^\d{4}-\d\d-\d\d \d\d-\d\d/, ""))) return "";
  const s = callSummary(name, md, mtimes[name]);
  if (!s.questions.length && !s.hasRecap) return "";
  const facts = [s.minutes && `${s.minutes} min`, `${s.questions.length} question${s.questions.length === 1 ? "" : "s"} asked`].filter(Boolean).join(" · ");
  return `<div class="card callSum"><b>Call summary</b> <span class="muted">· ${facts}</span>
    ${s.workOn.length ? `<div class="muted callSumHead">Work on</div>${renderMarkdown(s.workOn.map(x => `- ${x}`).join("\n"))}`
      : s.hasRecap ? "" : `<p class="muted">The AI recap adds what to work on.</p>`}
    ${s.questions.length ? `<button id="practiseCall" class="primary">Practise these questions</button>` : ""}</div>`;
}
let recapText = "";
$("recapBtn").onclick = async () => {
  if (!current) return;
  $("recapBtn").disabled = true; $("recapState").textContent = "Writing the recap…";
  const before = (await overlay.readSession(current)).split("\n## Recap\n")[0];
  recapText = "";
  const view = $("sessionView");
  const onChunk = t => { recapText += t; view.innerHTML = renderMarkdown(`${before}\n\n## Recap\n\n${recapText}`); view.parentElement.scrollTop = view.parentElement.scrollHeight; };
  recapListener = onChunk;
  const r = await overlay.recapSession(current);
  recapListener = null;
  $("recapBtn").disabled = false;
  $("recapState").textContent = r.ok ? `✓ saved · ${r.by}` : r.error;
  if (r.ok) openSession(current);
};
let recapListener = null;
overlay.on("recap:chunk", t => recapListener?.(t));
$("revealBtn").onclick = () => current && overlay.revealSession(current);
$("pdfBtn").onclick = async () => {
  if (!current) return;
  $("pdfBtn").disabled = true;
  const r = await overlay.exportPdf(current, renderMarkdown(await overlay.readSession(current)));
  $("pdfBtn").disabled = false;
  $("recapState").textContent = r.ok ? `✓ saved ${r.file}` : r.error;
};
$("trashBtn").onclick = async e => {
  if (e.target.textContent !== "Sure?") { e.target.textContent = "Sure?"; setTimeout(() => (e.target.textContent = "Move to Trash"), 3000); return; }
  await overlay.trashSession(current);
  current = null;
  $("sessionView").innerHTML = `<p class="muted">Moved to the Trash.</p>`;
  $("sessionActions").hidden = true;
  e.target.textContent = "Move to Trash";
  renderSessions();
};

// ================= updates =================
let pendingUpdate = null, justUpdated = null;
/** The bar at the top: "X is available" (with Update and restart), else "Updated to X" right after an update. */
function showUpdate(u) {
  pendingUpdate = u;
  const done = !u && justUpdated;
  $("updateBar").hidden = !u && !done;
  $("updateBtn").hidden = !u;
  $("updateClose").hidden = !done;
  if (u) $("updateText").innerHTML = `<b>Overlay ${esc(u.version)}</b> is available. You have ${esc(info?.version ?? "")}.`;
  else if (done) $("updateText").innerHTML = `<b>Updated to ${esc(done.version)}.</b> See what this version added.`;
}
overlay.on("update", showUpdate);
// Opens overlayai.dev/whats-new at that version, in the browser.
$("updateNotes").onclick = e => { e.preventDefault(); const t = pendingUpdate ?? justUpdated; if (t) overlay.openUrl(t.whatsNew ?? t.url); };
$("updateClose").onclick = () => { justUpdated = null; overlay.updateSeen(); showUpdate(pendingUpdate); };
$("updateBtn").onclick = async () => {
  $("updateBtn").disabled = true; $("updateBtn").textContent = "Downloading…"; $("updateProgress").hidden = false;
  const r = await overlay.installUpdate();
  $("updateProgress").hidden = true;
  if (!r.ok) { $("updateBtn").disabled = false; $("updateBtn").textContent = "Try again"; $("updateText").textContent = r.error; return; }
  $("updateText").textContent = r.installed ? `Installed ${r.installed}. Restarting…` : "Downloaded. Drag Overlay onto Applications in the window that opened, then reopen it.";
  $("updateBtn").hidden = true;
};
$("checkUpdates").onchange = () => set({ checkUpdates: $("checkUpdates").checked });
$("checkNow").onclick = async () => {
  $("checkNow").disabled = true; $("updateState").textContent = "Checking…";
  const r = await overlay.checkUpdate();
  $("checkNow").disabled = false;
  $("updateState").textContent = !r.reachable ? "Couldn't reach GitHub. Check your internet connection." : r.update ? `Version ${r.update.version} is available (see the bar at the top).` : `You're up to date (${r.current}).`;
};

// ================= General page =================
async function renderGeneral() {
  await refreshInfo();
  $("checkUpdates").checked = S.checkUpdates;
  $("syncSessions").checked = S.syncSessions;
  $("shareUsage").checked = S.shareUsage !== false;
  showSync(await overlay.syncStatus());
  $("hiddenFromCapture").checked = S.hiddenFromCapture;
  $("showTray").checked = S.showTray;
  $("opacity").value = S.opacity;
  $("opacityVal").textContent = `${Math.round(S.opacity * 100)}%`;
  $("useBrowser").checked = S.useBrowser;
  $("useLibrary").checked = S.useLibrary;
  $("libraryUrl").value = S.libraryUrl;
  $("libraryToken").placeholder = info.keys.library ? "saved · paste a new one to replace it" : "paste your token";
  showBridge(await overlay.bridgeInfo());
  showLibrary(await overlay.libraryStatus());
  showAccount(await overlay.accountInfo());
}

// ---- account (Sign in with Google through overlayai.dev) ----
let site = "https://overlayai.dev";
/** The account row at the bottom of the sidebar: "Sign in with Google", or who's signed in (opens General). */
function showSideAccount(a) {
  const u = a.account;
  $("sideSignIn").hidden = !!u; $("sideUser").hidden = !u;
  if (!u) return;
  const name = u.name || u.handle || u.email;
  $("sideAv").textContent = (name[0] || "?").toUpperCase();
  $("sideName").textContent = name;
  $("sideEmail").textContent = u.email || "";
  $("sideHint").textContent = "";
}
async function startSignIn(stateEl) {
  try {
    await overlay.signIn();
    stateEl.textContent = "Finish signing in in your browser, then come back here.";
  } catch (e) { stateEl.innerHTML = `<span class="off">${esc(String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ""))}</span>`; }
}
$("sideSignIn").onclick = () => startSignIn($("sideHint"));
$("sideUser").onclick = () => go("general");

function showAccount(a) {
  site = a.site;
  showSideAccount(a);
  const u = a.account;
  $("acctOut").hidden = !!u; $("acctIn").hidden = !u;
  $("libraryManual").hidden = !!u; // the account supplies the server and token
  if (!u) return;
  const name = u.name || u.handle || u.email;
  $("acctAv").textContent = (name[0] || "?").toUpperCase();
  $("acctName").textContent = name;
  $("acctEmail").textContent = u.email;
  $("libraryUrl").value = S.libraryUrl;
  $("libraryToken").placeholder = "saved · from your sign-in";
}
overlay.on("account", a => { S.account = a.account; S.libraryUrl = a.account ? a.site : S.libraryUrl; $("signInState").textContent = ""; if (page === "general") showAccount(a); else showSideAccount(a); if (page === "models") renderModels(); if (page === "interview") renderChecks(); });
overlay.on("library", l => { if (page === "general") showLibrary(l); });
$("signIn").onclick = () => startSignIn($("signInState"));
$("signOut").onclick = async () => {
  $("signOut").disabled = true;
  const a = await overlay.signOut();
  S.account = null; S.libraryUrl = (await overlay.getSettings()).libraryUrl;
  $("libraryUrl").value = S.libraryUrl;
  $("libraryToken").placeholder = "paste your token";
  showAccount(a); showLibrary(await overlay.libraryStatus());
  $("signOut").disabled = false;
};
$("openHub").onclick = () => overlay.openUrl(`${site}/dashboard`);
$("openInterviews").onclick = e => { e.preventDefault(); overlay.openUrl(`${site}/interviews`); };
$("syncSessions").onchange = () => set({ syncSessions: $("syncSessions").checked });
$("shareUsage").onchange = () => set({ shareUsage: $("shareUsage").checked });
function showSync(st) {
  $("syncState").textContent = !st ? "" : st.error ? `· Couldn't sync just now (${st.error}); it tries again later.` : `· Synced ${new Date(st.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
}
overlay.on("sync", st => { if (page === "general") showSync(st); });

// ---- browser extension ----
const ago = t => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? "just now" : m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`; };
function showBridge(b) {
  $("bridgeKey").value = b.key;
  $("bridgeState").innerHTML = b.error ? `<span class="off">${esc(b.error)}</span>`
    : b.last ? `<span class="on">✓</span> last question: ${esc(b.last.source)} · ${esc(b.last.title)} · ${ago(b.last.at)}`
    : "Ready. Waiting for the extension (nothing received yet).";
}
overlay.on("bridge", b => { if (page === "general") showBridge(b); });
$("useBrowser").onchange = () => set({ useBrowser: $("useBrowser").checked });
$("copyBridgeKey").onclick = async () => { await overlay.copy($("bridgeKey").value); $("copyBridgeKey").textContent = "Copied"; setTimeout(() => ($("copyBridgeKey").textContent = "Copy key"), 1500); };
$("newBridgeKey").onclick = async () => showBridge(await overlay.bridgeNewKey());
$("getExtension").onclick = e => { e.preventDefault(); overlay.openUrl("https://github.com/Gaurav06120714/overlay-ai/releases/latest/download/Overlay-Extension.zip"); };

// ---- your solved problems ----
function showLibrary(l) {
  $("libraryState").innerHTML = l.error ? `<span class="off">${esc(l.error)}</span>`
    : !l.connected ? "Not connected."
    : `<span class="on">✓ Connected</span> · ${l.solutionsAvailable ? `${l.solved} solved problem${l.solved === 1 ? "" : "s"} with your code` : "this server doesn't share solutions yet, so only your stats are used"}${l.record ? ` · ${esc(l.record.split(".")[0].replace(/^Their coding practice record: /, ""))}` : ""}`;
}
$("useLibrary").onchange = () => set({ useLibrary: $("useLibrary").checked });
$("libraryTest").onclick = async () => {
  $("libraryTest").disabled = true; $("libraryState").textContent = "Connecting…";
  await set({ libraryUrl: $("libraryUrl").value.trim() });
  if ($("libraryToken").value.trim()) { info.keys = await overlay.setKey("library", $("libraryToken").value.trim()); $("libraryToken").value = ""; }
  showLibrary(await overlay.libraryTest());
  $("libraryToken").placeholder = info.keys.library ? "saved · paste a new one to replace it" : "paste your token";
  $("libraryTest").disabled = false;
};
$("hiddenFromCapture").onchange = () => set({ hiddenFromCapture: $("hiddenFromCapture").checked });
$("showTray").onchange = () => set({ showTray: $("showTray").checked });
$("opacity").oninput = () => { $("opacityVal").textContent = `${Math.round($("opacity").value * 100)}%`; set({ opacity: Number($("opacity").value) }); };
$("quitBtn").onclick = () => overlay.quit();

// ================= events from the main process =================
overlay.on("progress", (kind, fraction, status) => {
  if (kind === "whisper") { $("sttLog").textContent = status; return; }
  if (kind === "ollama-install") { $("ollamaLog").textContent = status; return; }
  if (kind === "update") { $("updateProgress").firstElementChild.style.width = `${Math.round(fraction * 100)}%`; $("updateBtn").textContent = `Downloading… ${Math.round(fraction * 100)}%`; return; }
  const bar = $(kind === "ollama" ? "ollamaProgress" : "speechProgress");
  bar.firstElementChild.style.width = `${Math.round(Math.max(0, fraction) * 100)}%`;
  if (kind === "ollama" && status) $("ollamaLog").textContent = `${status}${fraction > 0 ? ` ${Math.round(fraction * 100)}%` : ""}`;
});
// file is null when nothing was said or asked (no session saved): go back to the Interview page instead.
// After a call with questions in it, the AI recap writes itself (it fills the summary card's "Work on").
overlay.on("interview-ended", async file => {
  if (!file) return go("interview");
  go("sessions");
  await renderSessions(file);
  const md = await overlay.readSession(file);
  if (current === file && !md.includes("\n## Recap\n") && /^### \d+\.|\*\*Them:\*\*/m.test(md)) $("recapBtn").click();
});
overlay.on("settings-changed", s => { S = s; });
overlay.on("fullscreen", on => document.body.classList.toggle("fullscreen", !!on));
window.addEventListener("focus", () => { if (page === "interview") renderChecks(); });

// ================= start =================
(async () => {
  await refreshInfo();
  $("version").textContent = `Version ${info.version}`;
  showSideAccount(await overlay.accountInfo());
  justUpdated = info.justUpdated;
  showUpdate(info.update);
  go("interview");
})();
