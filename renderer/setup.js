// First-run setup + shortcut recording. Shares globals ($, S, info, set, showView, startListening) with app.js.

const ACTION_LABELS = {
  toggle: "Show / hide Overlay", answer: "Answer now", screenshot: "Add screenshot", chat: "Type a question",
  settings: "Open settings", hidden: "Hidden from screen share on/off", prev: "Previous answer", next: "Next answer",
  newSession: "New session",
};
const STATE_TEXT = { ok: "", taken: "taken by another app", invalid: "not allowed", off: "off" };
let recording = false;

// ================= shortcut recorder =================
/** Waits for the next key combination. Resolves with an accelerator, "" (turn off) or null (cancelled). */
function recordShortcut(btn) {
  return new Promise(async resolve => {
    recording = true;
    const label = btn.textContent;
    btn.textContent = "press keys…"; btn.classList.add("recording");
    await overlay.suspendShortcuts(); // so pressing an existing shortcut doesn't fire it
    const onKey = e => {
      e.preventDefault(); e.stopPropagation();
      const acc = toAccelerator(e);
      if (acc === null && e.code !== "Escape") return; // keep waiting (only modifiers held, or a bare key)
      document.removeEventListener("keydown", onKey, true);
      recording = false;
      btn.classList.remove("recording"); btn.textContent = label;
      resolve(e.code === "Escape" ? null : acc);
    };
    document.addEventListener("keydown", onKey, true);
  });
}

async function changeShortcut(action, btn) {
  const acc = await recordShortcut(btn);
  const states = acc === null ? await overlay.applyShortcuts() : await overlay.setShortcut(action, acc);
  info = await overlay.getSettings(); S = info.settings; showStatus();
  return states;
}

async function renderShortcutList(states) {
  states ??= await overlay.applyShortcuts();
  const list = $("shortcutList");
  list.innerHTML = "";
  for (const [action, label] of Object.entries(ACTION_LABELS)) {
    const row = document.createElement("div");
    row.className = "sc";
    const st = states[action];
    row.innerHTML = `<span>${label}</span><button class="keycap">${prettyAccelerator(S.shortcuts[action])}</button><span class="state ${st === "ok" ? "" : "off"}">${STATE_TEXT[st] ?? ""}</span>`;
    row.querySelector("button").onclick = async e => renderShortcutList(await changeShortcut(action, e.currentTarget));
    list.append(row);
  }
}
$("resetShortcuts").onclick = async () => {
  await set({ shortcuts: info.defaults });
  renderShortcutList(await overlay.applyShortcuts());
};

// ================= setup =================
async function openSetup() {
  info = await overlay.getSettings(); S = info.settings;
  showView("setup");
  fillSetup();
}

async function fillSetup() {
  // 1. shortcut
  const t = S.shortcuts.toggle;
  const preset = ["Alt+Space", "Control+Space"].includes(t) ? t : "custom";
  document.querySelector(`input[name=mainKey][value="${preset}"]`).checked = true;
  $("setupRecord").textContent = preset === "custom" && t ? prettyAccelerator(t) : "record";
  showMainKeyState((await overlay.applyShortcuts()).toggle);
  // 2-4
  showPermissions(info.permissions);
  fillSetupOllama();
  fillSetupListening(info.localStt);
}

function showMainKeyState(state) {
  const k = prettyAccelerator(S.shortcuts.toggle);
  $("mainKeyStatus").innerHTML = state === "ok" ? `<span class="on">✓ ${k} works.</span>`
    : state === "taken" ? `<span class="off">${k} is taken by another app (maybe ChatGPT). Pick another one.</span>`
    : `<span class="off">${k} can't be used. Pick another one.</span>`;
}

document.querySelectorAll("input[name=mainKey]").forEach(r => r.onchange = async () => {
  if (r.value === "custom") return $("setupRecord").click();
  const states = await overlay.setShortcut("toggle", r.value);
  info = await overlay.getSettings(); S = info.settings; showStatus();
  showMainKeyState(states.toggle);
});
$("setupRecord").onclick = async e => {
  document.querySelector(`input[name=mainKey][value=custom]`).checked = true;
  const states = await changeShortcut("toggle", e.currentTarget);
  $("setupRecord").textContent = prettyAccelerator(S.shortcuts.toggle);
  showMainKeyState(states.toggle);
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
setInterval(async () => { if (view === "setup") showPermissions(await overlay.permissions()); }, 2000);

async function fillSetupOllama() {
  const r = await overlay.ollamaModels();
  const box = $("setupOllamaActions");
  box.innerHTML = "";
  const btn = (label, fn) => { const b = document.createElement("button"); b.textContent = label; b.onclick = fn; box.append(b, " "); return b; };
  if (!r.ok) {
    $("setupOllama").innerHTML = `<span class="warn">Ollama isn't running.</span> Install it (free), open it, then check again.`;
    btn("get Ollama", () => overlay.openUrl("https://ollama.com/download"));
    btn("check again", fillSetupOllama);
  } else if (!r.models.length) {
    $("setupOllama").innerHTML = `Ollama is running. Download a model:`;
    btn("qwen2.5-coder:7b · 4.7 GB (16 GB Macs)", () => pull("qwen2.5-coder:7b"));
    btn("qwen2.5:3b · 1.9 GB (8 GB Macs)", () => pull("qwen2.5:3b"));
  } else {
    const vision = r.models.some(m => m.vision);
    $("setupOllama").innerHTML = `<span class="on">✓ Ollama ready:</span> ${r.models.map(m => m.name).join(", ")}${vision ? "" : ". No vision model yet, so screenshots need one:"}`;
    if (!vision) btn("gemma3:4b · 3.3 GB (reads screenshots)", () => pull("gemma3:4b"));
  }
}

async function pull(model) {
  $("ollamaProgress").hidden = false;
  $("setupOllama").textContent = `Downloading ${model}…`;
  $("setupOllamaActions").innerHTML = "";
  const r = await overlay.pullModel(model);
  $("ollamaProgress").hidden = true;
  if (!r.ok) $("setupOllama").innerHTML = `<span class="off">${r.error}</span>`;
  else await set(model === "gemma3:4b" ? { ollamaVisionModel: model } : { ollamaModel: model });
  fillSetupOllama();
}

function fillSetupListening(st) {
  $("setupWhisper").innerHTML = st.binary ? `<span class="on">✓ installed</span>` : st.brew ? `<span class="warn">not installed</span>` : `<span class="off">needs Homebrew (brew.sh)</span>`;
  $("setupWhisperBtn").hidden = !!st.binary || !st.brew;
  $("setupModel").innerHTML = st.model ? `<span class="on">✓ downloaded</span>` : `<span class="warn">not downloaded</span>`;
  $("setupModelBtn").hidden = !!st.model;
}
$("setupWhisperBtn").onclick = async () => {
  $("setupWhisperBtn").disabled = true;
  $("setupLog").textContent = "Installing with Homebrew… this can take a minute.";
  const r = await overlay.installWhisper();
  $("setupWhisperBtn").disabled = false;
  $("setupLog").textContent = r.ok ? "" : r.error;
  if (r.ok) fillSetupListening(r.status);
};
$("setupModelBtn").onclick = async () => {
  $("setupModelBtn").disabled = true; $("speechProgress").hidden = false;
  const r = await overlay.downloadSpeechModel();
  $("setupModelBtn").disabled = false; $("speechProgress").hidden = true;
  if (r.ok) fillSetupListening(r.status); else $("setupLog").textContent = r.error;
};

overlay.on("progress", (kind, fraction, status) => {
  if (kind === "whisper") { $("setupLog").textContent = status; return; }
  const bar = $(kind === "ollama" ? "ollamaProgress" : "speechProgress");
  bar.firstElementChild.style.width = `${Math.round(Math.max(0, fraction) * 100)}%`;
  if (kind === "ollama" && status) $("setupOllama").textContent = `${status} ${fraction > 0 ? Math.round(fraction * 100) + "%" : ""}`;
});

async function finishSetup() {
  await set({ setupDone: true });
  showView("main");
  startListening();
}
$("setupDone").onclick = finishSetup;
$("setupSkip").onclick = finishSetup;
$("rerunSetup").onclick = openSetup;
overlay.on("open-setup", openSetup);
