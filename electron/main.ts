import { app, BrowserWindow, globalShortcut, ipcMain, desktopCapturer, screen, session, shell, Tray, Menu, nativeImage, clipboard, systemPreferences, dialog, Notification } from "electron";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { getSettings, updateSettings, setKey, getKey, keyStatus, KEY_NAMES, DEFAULT_SHORTCUTS, ALWAYS_ON, type Settings, type KeyName, type CloudPreset, type Action } from "./settings";
import { streamAnswer, ollamaModels, cloudModels, cloudKeyName, warmOllama, warmVision, unloadOllama, pullOllama, deleteOllama, ollamaStatus, installOllama, startOllama, systemPrompt, taskPrompt, CLOUD, LANGUAGES, RECAP_SYSTEM, type AskRequest, type Task } from "./ai";
import { startLocalStt, stopLocalStt, pushFrame, flushLocalStt, speechmaticsToken, localSttStatus, modelDir, downloadSpeechModel, installWhisper, modelToDownload } from "./stt";
import { knownShortcuts, canonical } from "./conflicts";
import { readResume, RESUME_TYPES } from "./resume";
import { keepOnScreen, clampPopupSize } from "./geometry";
import { latestRelease, isNewer, downloadDmg, installFromDmg, currentBundle, removeOldBundle, whatsNewUrl, type Release } from "./update";
import { initTelemetry, track, trackAi } from "./telemetry";
import { startBridge, problemContext, BRIDGE_PORT, type Problem } from "./bridge";
import { loadLibrary, matchSolved, solutionContext, type Library } from "./library";
import { SITE, signInUrl, takeState, exchange, whoAmI, revoke } from "./account";
import { collect, push, type SyncState } from "./sync";
import crypto from "node:crypto";

app.setName("Overlay"); // keeps settings in ~/Library/Application Support/Overlay for dev and packaged builds

// The pages have the app's API (AI, sessions, resume): they must only ever show Overlay's own files.
// A link or a file dropped on a window would otherwise load there; open web links in the browser instead.
app.on("web-contents-created", (_e, wc) => {
  wc.on("will-navigate", (ev, url) => { if (!url.startsWith(pathToFileURL(RENDERER).href + "/")) ev.preventDefault(); });
  wc.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: "deny" }; });
});
// One copy at a time: a second copy would add a second menu bar icon and fight over the same shortcuts.
if (!app.requestSingleInstanceLock()) app.exit(0);
app.on("second-instance", () => showHome());

const RENDERER = path.join(__dirname, "../../renderer");
const ASSETS = path.join(__dirname, "../../assets");
const sessionsDir = () => path.join(app.getPath("documents"), "Overlay Sessions");

let home: BrowserWindow | undefined;      // the main app: profile, resume, models, settings, sessions
let overlay: BrowserWindow | undefined;   // the mini popup, only while an interview runs
let tray: Tray | undefined;
let quitting = false;
let answering: AbortController | undefined;
let interview: { started: number; file: string } | undefined;

const alive = (w?: BrowserWindow): w is BrowserWindow => !!w && !w.isDestroyed();
const toHome = (ch: string, ...a: unknown[]) => { if (alive(home)) home.webContents.send(ch, ...a); };
const toOverlay = (ch: string, ...a: unknown[]) => { if (alive(overlay)) overlay.webContents.send(ch, ...a); };
const logConsole = (w: BrowserWindow, tag: string) =>
  w.webContents.on("console-message", (e: Electron.Event<Electron.WebContentsConsoleMessageEventParams>) => console.log(`[${tag}] ${e.message} (line ${e.lineNumber})`));

// ================= main app window =================

let homeIdle: NodeJS.Timeout | undefined;
const HOME_IDLE = 10 * 60 * 1000;

/** Saves the main window's size, place and state (debounced: resizing fires many events). */
let saveHomeTimer: NodeJS.Timeout | undefined;
function saveHomeState() {
  clearTimeout(saveHomeTimer);
  saveHomeTimer = setTimeout(() => {
    if (!alive(home)) return;
    const state = home.isFullScreen() ? "fullscreen" : home.isMaximized() ? "maximized" : "normal";
    // Full screen / maximized: keep the last normal bounds so leaving them restores the size you had.
    updateSettings(state === "normal" ? { homeState: state, homeBounds: home.getBounds() } : { homeState: state });
  }, 400);
}

function showHome() {
  if (!alive(home)) {
    const s = getSettings();
    const areas = screen.getAllDisplays().map(d => d.workArea);
    const b = s.homeBounds;
    const pos = b ? keepOnScreen({ x: b.x, y: b.y }, b, areas, { x: NaN, y: NaN }) : undefined;
    const placed = b && pos && !Number.isNaN(pos.x); // on a monitor that's still connected
    home = new BrowserWindow({
      width: b?.width ?? 1040, height: b?.height ?? 720, ...(placed ? { x: b.x, y: b.y } : {}),
      minWidth: 760, minHeight: 540, show: false,
      titleBarStyle: "hiddenInset", backgroundColor: "#F5F6F8", title: "Overlay",
      fullscreenable: true,
      webPreferences: { preload: path.join(__dirname, "preload.js") },
    });
    home.setContentProtection(s.hiddenFromCapture);
    logConsole(home, "home");
    home.loadFile(path.join(RENDERER, "home.html"));
    home.once("ready-to-show", () => {
      if (s.homeState === "maximized") home?.maximize();
      home?.show(); app.focus({ steal: true });
      if (s.homeState === "fullscreen") home?.setFullScreen(true);
    });
    for (const ev of ["resize", "move", "maximize", "unmaximize"] as const) home.on(ev as "resize", saveHomeState);
    // The page drops the traffic-light padding in full screen.
    home.on("enter-full-screen", () => { toHome("fullscreen", true); saveHomeState(); });
    home.on("leave-full-screen", () => { toHome("fullscreen", false); saveHomeState(); });
    home.webContents.on("did-finish-load", () => toHome("fullscreen", !!home?.isFullScreen()));
    home.on("close", e => { // keep running in the menu bar
      if (quitting) return;
      e.preventDefault();
      // Hiding a full-screen window leaves a black, empty Space behind: leave full screen first.
      if (home?.isFullScreen()) { home.once("leave-full-screen", () => home?.hide()); home.setFullScreen(false); }
      else home?.hide();
    });
    // Hidden for 10 minutes: free its page (~60–100 MB); showHome builds it again in well under a second.
    home.on("hide", () => {
      clearTimeout(homeIdle);
      homeIdle = setTimeout(() => { if (alive(home) && !home.isVisible()) { home.destroy(); home = undefined; } }, HOME_IDLE);
      homeIdle.unref();
    });
    home.on("show", () => clearTimeout(homeIdle));
  } else { home.show(); home.focus(); app.focus({ steal: true }); } // switches to the window even from a full-screen app
  if (!interview) app.dock?.show();
}

// ================= interview popup =================

function createOverlay() {
  const s = getSettings();
  const primary = screen.getPrimaryDisplay().workArea;
  const fallback = { x: Math.round(primary.x + primary.width / 2 - 280), y: primary.y + 40 };
  // A saved position can be on a monitor that's no longer connected: fall back to the main screen.
  const size = clampPopupSize(s.popupSize ?? { width: 560, height: 500 }, primary);
  const pos = keepOnScreen(s.position, size, screen.getAllDisplays().map(d => d.workArea), fallback);
  overlay = new BrowserWindow({
    width: size.width, height: size.height, x: pos.x, y: pos.y,
    transparent: true, frame: false, hasShadow: false, resizable: false,
    alwaysOnTop: true, skipTaskbar: true, hiddenInMissionControl: true,
    type: "panel", focusable: false, show: false,
    webPreferences: { preload: path.join(__dirname, "preload.js") },
  });
  overlay.setContentProtection(s.hiddenFromCapture);       // the invisibility: excluded from screen share, recording, screenshots
  overlay.setAlwaysOnTop(true, "screen-saver");            // above full-screen apps
  overlay.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  overlay.setIgnoreMouseEvents(true, { forward: true });   // click-through except over controls
  overlay.setOpacity(s.opacity);
  overlay.on("moved", () => { if (alive(overlay)) { const [x, y] = overlay.getPosition(); updateSettings({ position: { x, y } }); } });
  logConsole(overlay, "overlay");
  overlay.loadFile(path.join(RENDERER, "overlay.html"));
  overlay.once("ready-to-show", () => overlay?.showInactive());
}

function sessionFileName(kind = "") {
  const d = new Date(), p = (n: number) => String(n).padStart(2, "0");
  const label = [kind, getSettings().company].filter(Boolean).join(" ").replace(/[^\w -]/g, "").slice(0, 40).trim() || "Interview";
  const base = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}-${p(d.getMinutes())} ${label}`;
  // Two interviews in the same minute must not overwrite each other.
  let name = `${base}.md`;
  for (let i = 2; fs.existsSync(path.join(sessionsDir(), name)); i++) name = `${base} (${i}).md`;
  return name;
}

let answersThisInterview = 0;
/** Provider and model names for usage stats (labels only). */
function aiLabel(vision = false): { provider: string; model: string } {
  const s = getSettings();
  if (s.provider === "ollama") return { provider: "ollama", model: vision ? s.ollamaVisionModel : s.ollamaModel };
  if (s.provider === "claude") return { provider: "claude", model: s.claudeModel };
  return { provider: s.cloudPreset, model: s.cloudModel || s.cloudPreset };
}
function noteAi(feature: string, started: number, ok: boolean, chars: number, vision = false, errorCode?: string) {
  const l = aiLabel(vision);
  const latencyMs = Date.now() - started;
  track("ai_answer", { ...l, latencyMs, ok, feature });
  // Overlay cloud answers are counted on the server already; don't count them twice.
  if (l.provider !== "overlay") trackAi({ ...l, ok, latencyMs, tokensOut: Math.ceil(chars / 4), feature, errorCode });
}

function startInterview() {
  if (interview) { overlay?.showInactive(); return; }
  clearTimeout(unloadTimer);
  interview = { started: Date.now(), file: sessionFileName() };
  answersThisInterview = 0;
  { const s = getSettings(); track("interview_started", { ...aiLabel(), mode: s.mode, stt: s.stt, language: s.language }); }
  home?.hide();
  app.dock?.hide();
  createOverlay();
  applyShortcuts();
  warmUp(true);
  refreshTray();
  // Fresh copy of their solved problems for this interview; re-warm afterwards so the practice record is in the cache.
  refreshLibrary().then(() => { if (interview && library?.record) warmUp(true); });
}

/** Ends the interview: the popup (and with it the microphone and system audio) goes away, the main app comes back. */
// Battery and memory: after an interview, give the AI model's RAM back (a few minutes later, so an AI recap of
// the session doesn't have to reload it), and let the hidden main window's page go after a while (a closed
// menu-bar app shouldn't hold a renderer).
let unloadTimer: NodeJS.Timeout | undefined;
const UNLOAD_AFTER = 3 * 60 * 1000;
function scheduleUnload() {
  clearTimeout(unloadTimer);
  unloadTimer = setTimeout(() => {
    const s = getSettings();
    if (!interview && s.provider === "ollama") unloadOllama([s.ollamaModel, s.ollamaVisionModel]);
  }, UNLOAD_AFTER);
  unloadTimer.unref();
}

function endInterview() {
  if (!interview) return;
  const file = interview.file;
  track("interview_completed", { durationSec: Math.round((Date.now() - interview.started) / 1000), answers: answersThisInterview, mode: getSettings().mode });
  interview = undefined;
  answering?.abort();
  stopLocalStt();
  scheduleUnload();
  if (alive(overlay)) overlay.destroy();
  overlay = undefined;
  applyShortcuts();
  refreshTray();
  showHome();
  notifyUpdate(); // one that arrived during the interview
  scheduleSync();
  // Nothing said and nothing asked means no session file: don't point the main window at a missing one.
  toHome("interview-ended", fs.existsSync(path.join(sessionsDir(), file)) ? file : null);
}

/** Asks the popup to save the session first, then ends (or ends anyway if it doesn't answer). */
function requestEnd() {
  if (!alive(overlay)) return endInterview();
  toOverlay("request-end");
  setTimeout(() => { if (interview) endInterview(); }, 2000);
}

function setHidden(on: boolean) {
  const s = updateSettings({ hiddenFromCapture: on });
  for (const w of [home, overlay]) if (alive(w)) w.setContentProtection(on);
  toHome("settings-changed", s); toOverlay("settings-changed", s);
  refreshTray();
}

// ================= menu bar icon =================

function refreshTray() {
  const s = getSettings();
  if (!s.showTray) { tray?.destroy(); tray = undefined; return; }
  if (!tray) {
    const icon = nativeImage.createFromPath(path.join(ASSETS, "trayTemplate.png"));
    icon.setTemplateImage(true);
    tray = new Tray(icon);
    tray.setToolTip("Overlay");
  }
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: "Open Overlay", click: showHome },
    ...(update ? [{ label: `Update to ${update.version}…`, click: showHome }] : []),
    interview ? { label: "End interview", click: requestEnd } : { label: "Start interview", click: startInterview },
    { label: "Hidden from screen share", type: "checkbox", checked: s.hiddenFromCapture, click: i => setHidden(i.checked) },
    { type: "separator" },
    { label: "Quit Overlay", click: () => app.quit() },
  ]));
}

// ================= shortcuts =================

type ShortcutInfo = { status: "ok" | "taken" | "invalid" | "off" | "waiting" | "duplicate"; conflict?: string };
const ACTIONS: Record<Action, () => void> = {
  toggle: () => {
    if (interview) return overlay?.isVisible() ? overlay.hide() : overlay?.showInactive();
    if (alive(home) && home.isVisible() && home.isFocused()) return home.hide(); // second press hides it again
    showHome();
  },
  answer: () => toOverlay("hotkey", "answer"),
  screenshot: () => toOverlay("hotkey", "screenshot"),
  chat: () => toOverlay("hotkey", "chat"),
  hidden: () => setHidden(!getSettings().hiddenFromCapture),
  prev: () => toOverlay("hotkey", "prev"),
  next: () => toOverlay("hotkey", "next"),
  mute: () => toOverlay("hotkey", "mute"),
};

let known: { at: number; map: Record<string, string> } = { at: 0, map: {} };
const conflicts = () => (Date.now() - known.at > 10000 ? (known = { at: Date.now(), map: knownShortcuts() }).map : known.map);

/** Registers "toggle" always and the interview shortcuts only during an interview. Reports each one's state. */
function applyShortcuts(): Record<Action, ShortcutInfo> {
  globalShortcut.unregisterAll();
  const info = {} as Record<Action, ShortcutInfo>;
  const { shortcuts } = getSettings();
  const others = conflicts();
  if (interview) {
    const step = 40;
    const move = (dx: number, dy: number) => () => { if (alive(overlay)) { const [x, y] = overlay.getPosition(); overlay.setPosition(x + dx, y + dy); } };
    globalShortcut.register("CommandOrControl+Shift+Up", move(0, -step));
    globalShortcut.register("CommandOrControl+Shift+Down", move(0, step));
    globalShortcut.register("CommandOrControl+Shift+Left", move(-step, 0));
    globalShortcut.register("CommandOrControl+Shift+Right", move(step, 0));
  }
  const usedBy = new Map<string, Action>(); // the same keys set for two Overlay actions
  for (const action of Object.keys(ACTIONS) as Action[]) {
    const accel = shortcuts[action];
    if (!accel) { info[action] = { status: "off" }; continue; }
    const first = usedBy.get(canonical(accel));
    if (first) { info[action] = { status: "duplicate", conflict: first }; continue; }
    usedBy.set(canonical(accel), action);
    const conflict = others[canonical(accel)];
    const active = interview || ALWAYS_ON.includes(action);
    try {
      const ok = globalShortcut.register(accel, ACTIONS[action]);
      if (ok && !active) globalShortcut.unregister(accel); // just checking it's free; it switches on when the interview starts
      info[action] = { status: !ok ? "taken" : active ? "ok" : "waiting", conflict };
    } catch { info[action] = { status: "invalid", conflict }; }
  }
  refreshTray();
  return info;
}

// ================= helpers =================

let warmed = "";
/** Loads the Ollama model; at interview start also pre-reads the full prompt (resume etc.) so the first answer is fast.
 *  Only during an interview: a local model holds 3–6 GB for 30 minutes once loaded, so opening Overlay or changing
 *  a setting must not load it. Starting an interview warms it while the popup appears. */
function warmUp(withPrompt = false) {
  const s = aiSettings();
  if (s.provider !== "ollama" || !interview) return;
  const system = withPrompt ? systemPrompt(s) : "";
  const key = `${s.ollamaModel}\n${system}`;
  if (warmed === key) return;
  warmed = key;
  warmOllama(s.ollamaModel, system).then(ok => { if (!ok) warmed = ""; });
}

const permissions = () => ({
  microphone: systemPreferences.getMediaAccessStatus("microphone"),
  screen: systemPreferences.getMediaAccessStatus("screen"),
});

/** Session names come from the page: a bare file name ending in .md inside the sessions folder, nothing else. */
const safeName = (name: string) => {
  const base = path.basename(String(name));
  if (!/^[^/\\]+\.md$/.test(base)) throw new Error("Not a session file");
  return path.join(sessionsDir(), base);
};
const wrap = async <T>(fn: () => Promise<T>) => { try { return { ok: true as const, ...(await fn()) }; } catch (e) { return { ok: false as const, error: (e as Error).message }; } };

// ================= IPC: windows and settings =================

ipcMain.handle("set-click-through", (_e, on: boolean) => { if (alive(overlay)) overlay.setIgnoreMouseEvents(on, { forward: true }); });
ipcMain.handle("set-focusable", (_e, on: boolean) => {
  if (!alive(overlay)) return;
  overlay.setFocusable(on);
  if (on) { app.focus({ steal: true }); overlay.focus(); } else overlay.blur();
});
// Minimize / expand: animated (macOS), back to the size you gave the popup.
const popupWorkArea = () => screen.getDisplayMatching(overlay!.getBounds()).workArea;
ipcMain.handle("overlay:collapse", (_e, collapsed: boolean) => {
  if (!alive(overlay)) return;
  const [x, y] = overlay.getPosition();
  const size = clampPopupSize(getSettings().popupSize ?? { width: 560, height: 500 }, popupWorkArea());
  overlay.setBounds({ x, y, width: size.width, height: collapsed ? 62 : size.height }, true);
});
// Resize from the corner grip: the page sends the size it wants while you drag, then "done" to save it.
ipcMain.handle("overlay:resize", (_e, want: { width: number; height: number }, done?: boolean) => {
  if (!alive(overlay)) return;
  const [x, y] = overlay.getPosition();
  const size = clampPopupSize(want, popupWorkArea());
  overlay.setBounds({ x, y, ...size });
  if (done) updateSettings({ popupSize: size });
  return size;
});
ipcMain.handle("quit", () => app.quit());
ipcMain.handle("restart", () => { app.relaunch(); app.exit(0); });
ipcMain.handle("copy", (_e, text: string) => clipboard.writeText(text));
ipcMain.handle("open-url", (_e, url: string) => { if (/^(https:\/\/|x-apple\.systempreferences:)/.test(url)) shell.openExternal(url); });

ipcMain.handle("settings:get", () => ({
  settings: getSettings(), keys: keyStatus(), cloud: CLOUD, localStt: localSttStatus(getSettings().language, getSettings().speechQuality), modelDir: modelDir(), languages: LANGUAGES,
  defaults: DEFAULT_SHORTCUTS, permissions: permissions(), interview: interview ? { started: interview.started } : null,
  version: appVersion(), update, justUpdated,
}));
ipcMain.handle("settings:set", (_e, patch: Partial<Settings>) => {
  if (patch.hiddenFromCapture !== undefined) setHidden(patch.hiddenFromCapture);
  const s = updateSettings(patch);
  if (patch.opacity !== undefined && alive(overlay)) overlay.setOpacity(s.opacity);
  if (patch.showTray !== undefined) refreshTray();
  if (patch.syncSessions) scheduleSync(0);
  if (patch.provider !== undefined || patch.ollamaModel !== undefined) warmUp();
  toHome("settings-changed", s); toOverlay("settings-changed", s);
  return s;
});
ipcMain.handle("key:set", (_e, name: KeyName, value: string) => {
  if (!KEY_NAMES.includes(name) || typeof value !== "string") throw new Error("Unknown key");
  setKey(name, value.slice(0, 500));
  return keyStatus();
});

ipcMain.handle("shortcuts:apply", () => applyShortcuts());
ipcMain.handle("shortcuts:set", (_e, action: Action, accel: string) => {
  updateSettings({ shortcuts: { ...getSettings().shortcuts, [action]: accel } });
  return applyShortcuts();
});
ipcMain.handle("shortcuts:suspend", () => globalShortcut.unregisterAll()); // while recording a new shortcut
ipcMain.handle("shortcuts:known", () => conflicts());

ipcMain.handle("permissions:get", () => permissions());
ipcMain.handle("permissions:request", async (_e, kind: "microphone" | "screen") => {
  if (kind === "microphone") await systemPreferences.askForMediaAccess("microphone");
  else {
    await desktopCapturer.getSources({ types: ["screen"], thumbnailSize: { width: 1, height: 1 } }).catch(() => []); // makes macOS list Overlay
    shell.openExternal("x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture");
  }
  return permissions();
});

// ================= IPC: interview =================

ipcMain.handle("interview:start", () => startInterview());
ipcMain.handle("interview:end", () => endInterview());
ipcMain.handle("interview:request-end", () => requestEnd());

// ================= IPC: resume =================

async function loadResume(file: string) {
  const text = await readResume(file);
  return { text, settings: updateSettings({ resume: text, resumeFile: path.basename(file) }) };
}
ipcMain.handle("resume:pick", async () => {
  const r = await dialog.showOpenDialog(home!, { title: "Choose your resume", properties: ["openFile"], filters: [{ name: "Resume", extensions: RESUME_TYPES }] });
  if (r.canceled || !r.filePaths[0]) return { ok: false, cancelled: true };
  const out = await wrap(() => loadResume(r.filePaths[0]));
  if (out.ok) trackResume(r.filePaths[0]);
  return out;
});
ipcMain.handle("resume:read", (_e, file: string) => wrap(() => loadResume(file)));
// Resume uploads: only the fact and the size band, never the text or the file name.
const trackResume = (file: string) => { try { track("resume_uploaded", { sizeKb: Math.round(fs.statSync(file).size / 1024), kind: path.extname(file).slice(1).toLowerCase().slice(0, 5) }); } catch { /* gone */ } };

// ================= IPC: AI models =================

ipcMain.handle("models:ollama", async () => { try { return { ok: true, models: await ollamaModels() }; } catch { return { ok: false, models: [] }; } });
ipcMain.handle("models:pull", (_e, model: string) => wrap(async () => {
  track("feature_used", { feature: "model_download", model: model.slice(0, 60) }); await pullOllama(model, (f, status) => toHome("progress", "ollama", f, status)); return {}; }));
ipcMain.handle("models:delete", (_e, model: string) => wrap(async () => { await deleteOllama(model); return {}; }));
ipcMain.handle("models:cloud", async (_e, preset: CloudPreset) => {
  try { return { ok: true, models: await cloudModels(preset, getKey(cloudKeyName(preset))) }; } catch (e) { return { ok: false, models: [], error: (e as Error).message }; }
});
ipcMain.handle("ollama:status", () => ollamaStatus());
ipcMain.handle("ollama:install", () => wrap(async () => {
  await installOllama(line => toHome("progress", "ollama-install", -1, line));
  await startOllama();
  return {};
}));
ipcMain.handle("ollama:start", async () => ({ ok: await startOllama() }));

ipcMain.handle("ask", async (_e, req: AskRequest) => {
  answering?.abort(); // a new question cancels the one still streaming
  const ac = (answering = new AbortController());
  const t0 = Date.now(); let chars = 0;
  const feature = req.prompt ? "recap" : req.typed ? "ask_bar" : req.screenshot ? "screenshot_answer" : "answer";
  try {
    const { context, used } = answerContext(req);
    const by = await streamAnswer({ ...req, context }, { settings: aiSettings(), key: getKey }, t => { chars += t.length; if (!ac.signal.aborted) toOverlay("answer:chunk", t); }, ac.signal);
    if (req.screenshot) warmUp(true); // bring the text model (and resume) back so the next spoken answer is fast
    if (interview) answersThisInterview++;
    noteAi(feature, t0, true, chars, !!req.screenshot);
    return { ok: true, by, used };
  } catch (e) {
    if (ac.signal.aborted) return { ok: false, cancelled: true };
    noteAi(feature, t0, false, chars, !!req.screenshot, "error");
    return { ok: false, error: (e as Error).message };
  }
});

// Prep and practice (main window): likely questions, the AI interviewer's next question, feedback on an answer.
let tasking: AbortController | undefined;
ipcMain.handle("ai:task", async (e, task: Task) => {
  tasking?.abort();
  const ac = (tasking = new AbortController());
  let text = "";
  const t0 = Date.now();
  try {
    const by = await streamAnswer({ transcript: [], prompt: taskPrompt(task, aiSettings()) }, { settings: aiSettings(), key: getKey },
      t => { text += t; if (!ac.signal.aborted && !e.sender.isDestroyed()) e.sender.send("task:chunk", t); }, ac.signal);
    if (task.kind === "prep") updateSettings({ prep: text.trim() });
    noteAi(`practice_${task.kind}`, t0, true, text.length);
    return { ok: true, by, text: text.trim() };
  } catch (err) {
    if (!ac.signal.aborted) noteAi(`practice_${task.kind}`, t0, false, text.length, false, "error");
    return ac.signal.aborted ? { ok: false, cancelled: true } : { ok: false, error: (err as Error).message };
  }
});

// ================= IPC: transcription =================

// Text goes back to the window that started listening: the interview popup, or the main window while practising.
ipcMain.handle("stt:start-local", e => wrap(async () => {
  const s = getSettings();
  await startLocalStt((who, text) => { if (!e.sender.isDestroyed()) e.sender.send("stt:text", who, text); }, s.language, s.speechQuality);
  return {};
}));
ipcMain.on("stt:frame", (_e, who: "me" | "them", buf: ArrayBuffer) => pushFrame(who, buf));
ipcMain.handle("stt:flush", () => flushLocalStt());
ipcMain.handle("stt:stop-local", () => stopLocalStt());
ipcMain.handle("stt:speechmatics-token", () => wrap(async () => ({ jwt: await speechmaticsToken(getKey("speechmatics")) })));
ipcMain.handle("stt:download-model", () => wrap(async () => {
  const { language, speechQuality } = getSettings();
  await downloadSpeechModel(f => toHome("progress", "speech", f, ""), modelToDownload(language, speechQuality));
  return { status: localSttStatus(language, speechQuality) };
}));
ipcMain.handle("stt:install-whisper", () => wrap(async () => { await installWhisper(line => toHome("progress", "whisper", -1, line)); return { status: localSttStatus(getSettings().language, getSettings().speechQuality) }; }));

// ================= IPC: sessions =================

ipcMain.handle("session:save", (_e, markdown: string) => {
  if (!interview) return;
  fs.mkdirSync(sessionsDir(), { recursive: true });
  fs.writeFileSync(path.join(sessionsDir(), interview.file), markdown);
});
ipcMain.handle("sessions:list", () => {
  try {
    return fs.readdirSync(sessionsDir()).filter(f => f.endsWith(".md"))
      .map(f => ({ name: f, mtime: fs.statSync(path.join(sessionsDir(), f)).mtimeMs }))
      .sort((a, b) => b.mtime - a.mtime);
  } catch { return []; }
});
// Practice history (scores and answer times over time) for the progress chart.
type PracticeRound = { question: string; score: number | null; seconds: number };
type PracticeRun = { id: string; started: number; mode: string; rounds: PracticeRound[] };
const historyFile = () => path.join(app.getPath("userData"), "practice-history.json");
const readHistory = (): PracticeRun[] => { try { return JSON.parse(fs.readFileSync(historyFile(), "utf8")); } catch { return []; } };
/** Keeps only well-formed, size-limited fields from the page: this file is written to disk. */
function cleanRun(r: PracticeRun): PracticeRun | null {
  if (!r || typeof r.id !== "string" || !Array.isArray(r.rounds)) return null;
  const num = (n: unknown, max: number) => (typeof n === "number" && Number.isFinite(n) ? Math.max(0, Math.min(max, n)) : null);
  return {
    id: r.id.slice(0, 40), started: num(r.started, 1e14) ?? Date.now(), mode: ["general", "coding", "behavioral"].includes(r.mode) ? r.mode : "general",
    rounds: r.rounds.slice(0, 200).map(x => ({ question: String(x?.question ?? "").slice(0, 400), score: num(x?.score, 10), seconds: num(x?.seconds, 36000) ?? 0 })),
  };
}
ipcMain.handle("practice:record", (_e, run: PracticeRun) => {
  const clean = cleanRun(run);
  if (!clean) return false;
  { const scored = clean.rounds.filter(r => typeof r.score === "number"); track("practice_completed", { questions: clean.rounds.length, mode: clean.mode,
    ...(scored.length ? { score: Math.round((scored.reduce((a, r) => a + (r.score as number), 0) / scored.length) * 10) / 10 } : {}) }); }
  const all = readHistory().filter(x => x.id !== clean.id);
  all.push(clean);
  fs.mkdirSync(path.dirname(historyFile()), { recursive: true });
  fs.writeFileSync(historyFile(), JSON.stringify(all.slice(-500)));
  scheduleSync();
  return true;
});
ipcMain.handle("practice:history", () => readHistory());

/** Saves a practice run as a session; the first save picks the file name, later saves pass it back. */
ipcMain.handle("practice:save", (_e, markdown: string, name?: string) => {
  const file = name ? safeName(name) : path.join(sessionsDir(), sessionFileName("Practice"));
  fs.mkdirSync(sessionsDir(), { recursive: true });
  fs.writeFileSync(file, String(markdown));
  return path.basename(file);
});
/** Saves a session as a PDF next to it (the page renders the Markdown; this prints it) and shows it in Finder. */
ipcMain.handle("sessions:pdf", (_e, name: string, html: string) => wrap(async () => {
  track("feature_used", { feature: "pdf_export" });
  const out = safeName(name).replace(/\.md$/, "") + ".pdf";
  const w = new BrowserWindow({ show: false, webPreferences: { javascript: false } });
  try {
    const css = "body{font:13px -apple-system,Helvetica,sans-serif;color:#111;margin:0;line-height:1.45}h1{font-size:20px}h2{font-size:16px;border-bottom:1px solid #ddd;padding-bottom:3px}h3{font-size:14px}pre{background:#f4f4f6;padding:8px;border-radius:6px;white-space:pre-wrap}code{font:12px Menlo,monospace}";
    await w.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(`<!doctype html><meta charset="utf-8"><style>${css}</style>${html}`)}`);
    fs.writeFileSync(out, await w.webContents.printToPDF({ pageSize: "A4", margins: { top: 0.6, bottom: 0.6, left: 0.6, right: 0.6 } }));
  } finally { w.destroy(); }
  shell.showItemInFolder(out);
  return { file: path.basename(out) };
}));
ipcMain.handle("sessions:read",(_e, name: string) => { try { return fs.readFileSync(safeName(name), "utf8"); } catch { return ""; } });
ipcMain.handle("sessions:reveal", (_e, name: string) => { try { shell.showItemInFolder(safeName(name)); } catch { /* not a session */ } });
ipcMain.handle("sessions:trash", (_e, name: string) => shell.trashItem(safeName(name))); // to the Trash, so it can be restored
ipcMain.handle("sessions:recap", async (_e, name: string) => {
  const file = safeName(name);
  const full = fs.readFileSync(file, "utf8").split("\n## Recap\n")[0];
  const { atime, mtime } = fs.statSync(file); // kept: the last save is when the call ended (its length, on the card and the website)
  // Long sessions: keep the start (who and what) plus the most recent part, so it fits the model's memory.
  const md = full.length > 24000 ? `${full.slice(0, 4000)}\n\n[…middle of the session trimmed…]\n\n${full.slice(-20000)}` : full;
  let recap = "";
  return wrap(async () => {
    const by = await streamAnswer({ transcript: [], prompt: { system: RECAP_SYSTEM, user: md } }, { settings: getSettings(), key: getKey },
      t => { recap += t; toHome("recap:chunk", t); }, new AbortController().signal);
    fs.writeFileSync(file, `${md.trimEnd()}\n\n## Recap\n_${by}_\n\n${recap}\n`);
    fs.utimesSync(file, atime, mtime);
    scheduleSync();
    return { by };
  });
});

// ================= browser extension + your solved problems =================

/** Settings for the AI, plus the practice record from "Your solved problems" when it's on. */
const aiSettings = () => {
  const s = getSettings();
  return { ...s, practiceRecord: s.useLibrary && library?.record ? library.record : "" };
};

// The problem the browser extension last sent (open coding tab or selected text). Used for an hour.
let browserProblem: Problem | null = null;
const PROBLEM_TTL = 60 * 60 * 1000;
const liveProblem = () => (getSettings().useBrowser && browserProblem && Date.now() - browserProblem.at < PROBLEM_TTL ? browserProblem : null);
const bridgeKey = () => getSettings().bridgeKey || updateSettings({ bridgeKey: crypto.randomBytes(18).toString("base64url") }).bridgeKey;
let bridgeError = "";
const bridgeInfo = () => ({
  port: BRIDGE_PORT, key: bridgeKey(), error: bridgeError,
  last: browserProblem ? { source: browserProblem.source, title: browserProblem.title || browserProblem.statement.slice(0, 60), at: browserProblem.at } : null,
});
function startBrowserBridge() {
  startBridge({
    key: bridgeKey,
    info: () => ({ version: appVersion(), interview: !!interview }),
    onError: e => { bridgeError = (e as NodeJS.ErrnoException).code === "EADDRINUSE" ? `Port ${BRIDGE_PORT} is in use by another app.` : e.message; },
    onAuth: finishSignIn,
    onProblem: p => {
      if (!getSettings().useBrowser) return;
      browserProblem = p;
      toOverlay("browser-problem", { source: p.source, title: p.title || p.statement.slice(0, 60) });
      toHome("bridge", bridgeInfo());
    },
  });
}
ipcMain.handle("bridge:info", () => bridgeInfo());
ipcMain.handle("bridge:new-key", () => { updateSettings({ bridgeKey: crypto.randomBytes(18).toString("base64url") }); return bridgeInfo(); });
ipcMain.handle("bridge:clear", () => { browserProblem = null; toOverlay("browser-problem", null); });
// The popup opens after the problem may already have arrived: it asks for the current one at start.
ipcMain.handle("bridge:current", () => { const p = liveProblem(); return p ? { source: p.source, title: p.title || p.statement.slice(0, 60) } : null; });

// Your solved problems: loaded at launch and at each interview start, cached in memory.
let library: Library | null = null;
let libraryError = "";
async function refreshLibrary() {
  const s = getSettings(), token = getKey("library");
  if (!s.libraryUrl || !token) { library = null; libraryError = ""; return libraryStatus(); }
  try { library = await loadLibrary(s.libraryUrl, token); libraryError = ""; }
  catch (e) { libraryError = (e as Error).message; } // keep the last good copy
  return libraryStatus();
}
const libraryStatus = () => ({
  connected: !!library, error: libraryError, solved: library?.solved.length ?? 0,
  solutionsAvailable: library?.solutionsAvailable ?? true, record: library?.record ?? "",
});
ipcMain.handle("library:status", () => libraryStatus());
ipcMain.handle("library:test", () => refreshLibrary());

// Sign in with Google (through overlayai.dev): the browser hands a single-use code back over the bridge, and the
// account's token becomes the "Your solved problems" connection, so it fills itself in.
const accountInfo = () => ({ account: getSettings().account, site: SITE });
ipcMain.handle("account:info", () => accountInfo());
ipcMain.handle("account:sign-in", () => {
  if (bridgeError) throw new Error(`Can't sign in: ${bridgeError}`);
  shell.openExternal(signInUrl(BRIDGE_PORT));
});
async function finishSignIn(state: string, code: string): Promise<string> {
  if (!takeState(state)) return "This sign-in wasn't started from this Mac, or it's more than 10 minutes old. Click Sign in with Google in Overlay again.";
  try {
    const token = await exchange(code);
    const account = await whoAmI(token);
    const old = getKey("library");
    setKey("library", token);
    if (old && old !== token && getSettings().account) revoke(old); // replaced an earlier sign-in
    updateSettings({ account, libraryUrl: SITE, useLibrary: true });
    toHome("account", accountInfo());
    showHome();
    toHome("library", await refreshLibrary());
    scheduleSync();
    return "";
  } catch (e) { return (e as Error).message; }
}

// Practice scores and interview recaps → the account, so overlayai.dev/interviews shows them (see sync.ts).
const syncFile = () => path.join(app.getPath("userData"), "sync-state.json");
let syncTimer: NodeJS.Timeout | undefined;
let syncStatus: { at: number; sent: number; error: string } | null = null;
function scheduleSync(delay = 5000) {
  clearTimeout(syncTimer);
  syncTimer = setTimeout(runSync, delay);
  syncTimer.unref();
}
async function runSync() {
  const s = getSettings(), token = getKey("library");
  if (!s.account || !s.syncSessions || !token) return;
  let state: SyncState = { account: "", sent: {} };
  try { state = JSON.parse(fs.readFileSync(syncFile(), "utf8")); } catch { /* first sync */ }
  const r = await push(SITE, token, s.account.email || s.account.handle, collect(sessionsDir(), readHistory()), state);
  try { fs.writeFileSync(syncFile(), JSON.stringify(r.state)); } catch { /* resent next time: harmless */ }
  syncStatus = { at: Date.now(), sent: r.sent, error: r.error ?? "" };
  if (r.error) console.warn("[sync]", r.error);
  toHome("sync", syncStatus);
}
ipcMain.handle("sync:status", () => syncStatus);
ipcMain.handle("account:sign-out", async () => {
  const token = getKey("library");
  if (token && getSettings().account) await revoke(token);
  setKey("library", "");
  updateSettings({ account: null, ...(getSettings().libraryUrl === SITE ? { libraryUrl: "" } : {}) });
  await refreshLibrary();
  return accountInfo();
});

/** What goes before the conversation: the problem from the browser and, if they've solved it before, their solution. */
const CODING_ASK = /\b(solve|problem|question on (my|the) screen|code|coding|function|algorithm|approach|complexity|implement|optimi[sz]e|bug|test case|edge case|data structure|array|string|linked list|tree|graph|dp|dynamic programming|recursion|sort|search)\b/i;
function answerContext(req: AskRequest): { context: string; used: string[] } {
  const parts: string[] = [], used: string[] = [];
  const asked = req.typed || [...req.transcript].reverse().find(t => t.who === "them")?.text || "";
  // The open coding problem only when this is about code; otherwise "tell me about yourself" got a LeetCode answer.
  const p0 = liveProblem();
  const p = p0 && (getSettings().mode === "coding" || !asked || CODING_ASK.test(asked)) ? p0 : null;
  if (p) { parts.push(problemContext(p)); used.push(`question from ${p.source}`); }
  if (getSettings().useLibrary && library?.solved.length) {
    const m = matchSolved(`${asked} ${p ? `${p.title} ${p.statement.slice(0, 1500)}` : ""}`, library.solved);
    if (m) { parts.push(solutionContext(m)); used.push("your solution"); }
  }
  return { context: parts.join("\n\n"), used };
}

/** Once: the old default (qwen2.5-coder) invented projects and numbers in non-coding answers. If the general model is
 *  installed, switch to it; if the user picks the coder model again later, it stays. */
async function moveToGeneralModel() {
  const s = getSettings();
  if (s.movedToGeneralModel || s.ollamaModel !== "qwen2.5-coder:7b") return;
  try {
    if (!(await ollamaModels()).some(m => m.name === "qwen2.5:7b")) return;
    updateSettings({ ollamaModel: "qwen2.5:7b", movedToGeneralModel: true });
    warmed = ""; warmUp();
  } catch { /* Ollama not running: try next launch */ }
}

// ================= updates =================

const appVersion = () => (JSON.parse(fs.readFileSync(path.join(__dirname, "../../package.json"), "utf8")) as { version: string }).version;
let update: Release | null = null;
/** Asks GitHub for the latest release (only when allowed, unless you pressed "Check now") and tells the main window. */
async function checkUpdates(manual = false) {
  if (!manual && !getSettings().checkUpdates) return null;
  const rel = await latestRelease();
  update = rel && isNewer(rel.version, appVersion()) ? rel : null;
  toHome("update", update);
  refreshTray();
  notifyUpdate();
  return { reachable: !!rel, latest: rel?.version ?? null, current: appVersion(), update };
}
/** One macOS notification per new version. Held during an interview: notifications show up in a screen share. */
function notifyUpdate() {
  if (!update || interview || getSettings().notifiedVersion === update.version || !Notification.isSupported()) return;
  updateSettings({ notifiedVersion: update.version });
  const n = new Notification({ title: `Overlay ${update.version} is available`, body: "Click to update and restart. You have " + appVersion() + "." });
  n.on("click", showHome); // the main window has the "Update and restart" bar
  n.show();
}
/** Set at launch when this version differs from the last one that ran: the main window says "Updated to X". */
let justUpdated: { version: string; whatsNew: string } | null = null;
function noteVersion() {
  const s = getSettings(), v = appVersion();
  if (s.lastRunVersion === v) return;
  if (s.lastRunVersion) justUpdated = { version: v, whatsNew: whatsNewUrl(v) };
  if (s.lastRunVersion) track("update_installed", { from: s.lastRunVersion.slice(0, 20), to: v });
  updateSettings({ lastRunVersion: v });
}
ipcMain.handle("update:seen", () => { justUpdated = null; });
ipcMain.handle("update:check", () => checkUpdates(true));
ipcMain.handle("update:install", async () => {
  const out = await installUpdate();
  if (!out.ok) track("update_failed", { to: update?.version ?? "?", reason: /permission|EACCES|EPERM/i.test(out.error) ? "permission" : /download|network|fetch|ENOTFOUND|timeout/i.test(out.error) ? "download" : /verify|signature|version/i.test(out.error) ? "verify" : "other" });
  return out;
});
const installUpdate = () => wrap(async () => {
  if (!update) throw new Error("There's no update to install.");
  if (interview) throw new Error("Finish the interview first, then update.");
  const rel = update;
  const dmg = await downloadDmg(rel, f => toHome("progress", "update", f, ""));
  const bundle = currentBundle(app.getPath("exe"));
  // Not installed in /Applications (run from source or from the DMG): open the DMG and let you drag it.
  if (!bundle || !bundle.startsWith("/Applications/")) { shell.openPath(dmg); return { opened: dmg }; }
  await installFromDmg(dmg, bundle, rel.version);
  fs.rmSync(dmg, { force: true });
  // Restart from the NEW app: this process's own path now points at the moved-away old copy.
  const execPath = path.join(bundle, "Contents", "MacOS", path.basename(app.getPath("exe")));
  setTimeout(() => { app.relaunch({ execPath }); app.exit(0); }, 800);
  return { installed: rel.version };
});

ipcMain.handle("screenshot", async () => {
  const d = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const scale = Math.min(d.scaleFactor, 1.5);
  // With hiding off the popup would be in its own screenshot, covering what you want read: fade it out briefly.
  const fadeSelf = alive(overlay) && !getSettings().hiddenFromCapture;
  if (fadeSelf) { overlay!.setOpacity(0); await new Promise(r => setTimeout(r, 150)); }
  const srcs = await desktopCapturer.getSources({ types: ["screen"], thumbnailSize: { width: Math.round(d.size.width * scale), height: Math.round(d.size.height * scale) } })
    .finally(() => { if (fadeSelf && alive(overlay)) overlay.setOpacity(getSettings().opacity); });
  const src = srcs.find(s => s.display_id === String(d.id)) ?? srcs[0];
  if (!src) return null;
  track("screenshot_taken", { provider: aiLabel(true).provider });
  // You'll ask about it next: load the vision model now. On most Macs it pushes the text model out of memory.
  if (getSettings().provider === "ollama") { warmed = ""; warmVision(getSettings()); }
  // 1600 px wide is plenty to read code, and smaller images make vision models answer faster.
  const img = src.thumbnail.getSize().width > 1600 ? src.thumbnail.resize({ width: 1600, quality: "good" }) : src.thumbnail;
  return img.toPNG().toString("base64"); // the popup itself is excluded thanks to content protection
});

// ================= start =================

// The page calls getDisplayMedia(); we answer with the screen plus loopback (system) audio.
app.whenReady().then(() => {
  session.defaultSession.setDisplayMediaRequestHandler(async (_req, cb) => {
    const [src] = await desktopCapturer.getSources({ types: ["screen"] });
    cb(src ? { video: src, audio: "loopback" } : {});
  });
  initTelemetry({ enabled: () => getSettings().shareUsage !== false, token: () => (getSettings().account ? getKey("library") : ""), version: appVersion() });
  { const s = getSettings(); track("app_open", { arch: process.arch, ...aiLabel(), stt: s.stt, mode: s.mode }); }
  noteVersion();
  showHome();
  applyShortcuts();
  try { removeOldBundle(currentBundle(app.getPath("exe"))); } catch { /* not writable: harmless */ }
  setTimeout(() => checkUpdates(), 8000);                       // after startup, so it never slows the first window
  setInterval(() => checkUpdates(), 6 * 60 * 60 * 1000).unref();
  startBrowserBridge();
  refreshLibrary();
  scheduleSync(15000); // anything recorded while offline or before this version
  moveToGeneralModel();
});
app.on("activate", showHome); // Dock icon click
app.on("before-quit", () => { quitting = true; });
app.on("will-quit", () => { globalShortcut.unregisterAll(); stopLocalStt(); });
