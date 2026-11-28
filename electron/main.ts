import { app, BrowserWindow, globalShortcut, ipcMain, desktopCapturer, screen, session, shell, Tray, Menu, nativeImage, clipboard, systemPreferences } from "electron";
import fs from "node:fs";
import path from "node:path";
import { getSettings, updateSettings, setKey, getKey, keyStatus, DEFAULT_SHORTCUTS, type Settings, type KeyName, type CloudPreset, type Action } from "./settings";
import { streamAnswer, ollamaModels, cloudModels, warmOllama, pullOllama, CLOUD, type AskRequest } from "./ai";
import { startLocalStt, stopLocalStt, pushFrame, flushLocalStt, speechmaticsToken, localSttStatus, modelDir, downloadSpeechModel, installWhisper } from "./stt";

app.setName("Overlay"); // keeps settings in ~/Library/Application Support/Overlay for dev and packaged builds

let win: BrowserWindow;
let tray: Tray | undefined;
let answering: AbortController | undefined;
const ASSETS = path.join(__dirname, "../../assets");

const send = (ch: string, ...args: unknown[]) => { if (win && !win.isDestroyed()) win.webContents.send(ch, ...args); };

// ---------------- window ----------------

function createOverlay() {
  const s = getSettings();
  const { width } = screen.getPrimaryDisplay().workAreaSize;
  const pos = s.position ?? { x: Math.round(width / 2 - 280), y: 40 };
  win = new BrowserWindow({
    width: 560, height: 500, x: pos.x, y: pos.y,
    transparent: true, frame: false, hasShadow: false, resizable: false,
    alwaysOnTop: true, skipTaskbar: true, hiddenInMissionControl: true,
    type: "panel", focusable: false, show: false,
    webPreferences: { preload: path.join(__dirname, "preload.js") },
  });
  win.setContentProtection(s.hiddenFromCapture);       // the invisibility: excluded from screen share, recording, screenshots
  win.setAlwaysOnTop(true, "screen-saver");            // above full-screen apps
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.setIgnoreMouseEvents(true, { forward: true });   // click-through except over controls
  win.setOpacity(s.opacity);
  win.on("moved", () => { const [x, y] = win.getPosition(); updateSettings({ position: { x, y } }); });
  win.webContents.on("console-message", (e: Electron.Event<Electron.WebContentsConsoleMessageEventParams>) =>
    console.log(`[renderer] ${e.message} (line ${e.lineNumber})`));
  win.loadFile(path.join(__dirname, "../../renderer/index.html"));
  win.once("ready-to-show", () => win.showInactive());
}

function setHidden(on: boolean) {
  updateSettings({ hiddenFromCapture: on });
  win.setContentProtection(on);
  send("settings-changed", getSettings());
  refreshTray();
}

function toggleVisible() { win.isVisible() ? win.hide() : win.showInactive(); }
function openSettings() { if (!win.isVisible()) win.showInactive(); send("open-settings"); }

// ---------------- menu bar icon ----------------

function refreshTray() {
  const s = getSettings();
  if (!s.showTray) { tray?.destroy(); tray = undefined; return; }
  if (!tray) {
    const icon = nativeImage.createFromPath(path.join(ASSETS, "trayTemplate.png"));
    icon.setTemplateImage(true); // macOS tints it for light/dark menu bars
    tray = new Tray(icon);
    tray.setToolTip("Overlay");
  }
  const k = (a: Action) => (s.shortcuts[a] ? `   ${pretty(s.shortcuts[a])}` : "");
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: `Show / Hide${k("toggle")}`, click: toggleVisible },
    { label: `Hidden from screen share${k("hidden")}`, type: "checkbox", checked: s.hiddenFromCapture, click: i => setHidden(i.checked) },
    { label: `Settings…${k("settings")}`, click: openSettings },
    { label: "Setup…", click: () => { if (!win.isVisible()) win.showInactive(); send("open-setup"); } },
    { label: "Open saved sessions", click: () => { fs.mkdirSync(sessionsDir(), { recursive: true }); shell.openPath(sessionsDir()); } },
    { type: "separator" },
    { label: "Quit Overlay", click: () => app.quit() },
  ]));
}

const pretty = (accel: string) => accel
  .replace(/CommandOrControl|Command|Cmd/g, "⌘").replace(/Control|Ctrl/g, "⌃").replace(/Alt|Option/g, "⌥").replace(/Shift/g, "⇧")
  .replace(/Enter|Return/g, "↵").replace(/Space/g, "Space").replace(/Left/g, "←").replace(/Right/g, "→").replace(/Up/g, "↑").replace(/Down/g, "↓")
  .replace(/\+/g, "");

// ---------------- system audio ----------------

// The page calls getDisplayMedia(); we answer with the screen plus loopback (system) audio.
function enableLoopback() {
  session.defaultSession.setDisplayMediaRequestHandler(async (_req, cb) => {
    const [src] = await desktopCapturer.getSources({ types: ["screen"] });
    cb(src ? { video: src, audio: "loopback" } : {});
  });
}

// ---------------- shortcuts ----------------

type ShortcutState = "ok" | "taken" | "invalid" | "off";
const ACTIONS: Record<Action, () => void> = {
  toggle: toggleVisible,
  answer: () => send("hotkey", "answer"),
  screenshot: () => send("hotkey", "screenshot"),
  chat: () => send("hotkey", "chat"),
  settings: openSettings,
  hidden: () => setHidden(!getSettings().hiddenFromCapture),
  prev: () => send("hotkey", "prev"),
  next: () => send("hotkey", "next"),
  newSession: () => send("hotkey", "new-session"),
};

/** (Re)registers every shortcut from settings. Returns how each one went so the UI can flag conflicts. */
function applyShortcuts(): Record<Action, ShortcutState> {
  globalShortcut.unregisterAll();
  const step = 40;
  const move = (dx: number, dy: number) => () => { const [x, y] = win.getPosition(); win.setPosition(x + dx, y + dy); };
  globalShortcut.register("CommandOrControl+Shift+Up", move(0, -step));
  globalShortcut.register("CommandOrControl+Shift+Down", move(0, step));
  globalShortcut.register("CommandOrControl+Shift+Left", move(-step, 0));
  globalShortcut.register("CommandOrControl+Shift+Right", move(step, 0));

  const { shortcuts } = getSettings();
  const state = {} as Record<Action, ShortcutState>;
  for (const action of Object.keys(ACTIONS) as Action[]) {
    const accel = shortcuts[action];
    if (!accel) { state[action] = "off"; continue; }
    try { state[action] = globalShortcut.register(accel, ACTIONS[action]) ? "ok" : "taken"; }
    catch { state[action] = "invalid"; }
  }
  refreshTray();
  return state;
}

// ---------------- sessions ----------------

const sessionsDir = () => path.join(app.getPath("documents"), "Overlay Sessions");

// ---------------- Ollama warm-up ----------------

let warmed = "";
function warmUp() {
  const s = getSettings();
  if (s.provider !== "ollama" || warmed === s.ollamaModel) return;
  warmed = s.ollamaModel;
  warmOllama(s.ollamaModel).then(ok => { if (!ok) warmed = ""; });
}

// ---------------- permissions ----------------

function permissions() {
  return {
    microphone: systemPreferences.getMediaAccessStatus("microphone"),
    screen: systemPreferences.getMediaAccessStatus("screen"),
  };
}

// ---------------- IPC ----------------

ipcMain.handle("set-click-through", (_e, on: boolean) => win.setIgnoreMouseEvents(on, { forward: true }));
ipcMain.handle("set-focusable", (_e, on: boolean) => {
  win.setFocusable(on);
  if (on) { app.focus({ steal: true }); win.focus(); } else win.blur();
});
ipcMain.handle("quit", () => app.quit());
ipcMain.handle("restart", () => { app.relaunch(); app.exit(0); });
ipcMain.handle("copy", (_e, text: string) => clipboard.writeText(text));
ipcMain.handle("open-url", (_e, url: string) => { if (/^(https:\/\/|x-apple\.systempreferences:)/.test(url)) shell.openExternal(url); });

ipcMain.handle("settings:get", () => ({
  settings: getSettings(), keys: keyStatus(), cloud: CLOUD, localStt: localSttStatus(), modelDir: modelDir(),
  defaults: DEFAULT_SHORTCUTS, permissions: permissions(),
}));
ipcMain.handle("settings:set", (_e, patch: Partial<Settings>) => {
  const s = updateSettings(patch);
  if (patch.opacity !== undefined) win.setOpacity(s.opacity);
  if (patch.hiddenFromCapture !== undefined) win.setContentProtection(s.hiddenFromCapture);
  if (patch.showTray !== undefined || patch.hiddenFromCapture !== undefined) refreshTray();
  if (patch.provider !== undefined || patch.ollamaModel !== undefined) warmUp();
  send("settings-changed", s);
  return s;
});
ipcMain.handle("key:set", (_e, name: KeyName, value: string) => { setKey(name, value); return keyStatus(); });

ipcMain.handle("shortcuts:apply", () => applyShortcuts());
ipcMain.handle("shortcuts:set", (_e, action: Action, accel: string) => {
  updateSettings({ shortcuts: { ...getSettings().shortcuts, [action]: accel } });
  return applyShortcuts();
});
ipcMain.handle("shortcuts:suspend", () => globalShortcut.unregisterAll()); // while recording a new shortcut

ipcMain.handle("permissions:get", () => permissions());
ipcMain.handle("permissions:request", async (_e, kind: "microphone" | "screen") => {
  if (kind === "microphone") await systemPreferences.askForMediaAccess("microphone");
  else {
    await desktopCapturer.getSources({ types: ["screen"], thumbnailSize: { width: 1, height: 1 } }).catch(() => []); // makes macOS list Overlay
    shell.openExternal("x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture");
  }
  return permissions();
});

ipcMain.handle("models:ollama", async () => { try { return { ok: true, models: await ollamaModels() }; } catch { return { ok: false, models: [] }; } });
ipcMain.handle("models:pull", async (_e, model: string) => {
  try {
    await pullOllama(model, (f, status) => send("progress", "ollama", f, status));
    return { ok: true };
  } catch (e) { return { ok: false, error: (e as Error).message }; }
});
ipcMain.handle("models:cloud", async (_e, preset: CloudPreset) => {
  try { return { ok: true, models: await cloudModels(preset, getKey(preset)) }; } catch (e) { return { ok: false, models: [], error: (e as Error).message }; }
});

ipcMain.handle("ask", async (_e, req: AskRequest) => {
  answering?.abort(); // a new question cancels the one still streaming
  const ac = (answering = new AbortController());
  try {
    const by = await streamAnswer(req, { settings: getSettings(), key: getKey }, t => { if (!ac.signal.aborted) send("answer:chunk", t); }, ac.signal);
    return { ok: true, by };
  } catch (e) {
    if (ac.signal.aborted) return { ok: false, cancelled: true };
    return { ok: false, error: (e as Error).message };
  }
});

ipcMain.handle("stt:start-local", async () => {
  try { await startLocalStt((who, text) => send("stt:text", who, text)); return { ok: true }; }
  catch (e) { return { ok: false, error: (e as Error).message }; }
});
ipcMain.on("stt:frame", (_e, who: "me" | "them", buf: ArrayBuffer) => pushFrame(who, buf));
ipcMain.handle("stt:flush", () => flushLocalStt());
ipcMain.handle("stt:stop-local", () => stopLocalStt());
ipcMain.handle("stt:speechmatics-token", async () => {
  try { return { ok: true, jwt: await speechmaticsToken(getKey("speechmatics")) }; } catch (e) { return { ok: false, error: (e as Error).message }; }
});
ipcMain.handle("stt:download-model", async () => {
  try { await downloadSpeechModel(f => send("progress", "speech", f, "")); return { ok: true, status: localSttStatus() }; }
  catch (e) { return { ok: false, error: (e as Error).message }; }
});
ipcMain.handle("stt:install-whisper", async () => {
  try { await installWhisper(line => send("progress", "whisper", -1, line)); return { ok: true, status: localSttStatus() }; }
  catch (e) { return { ok: false, error: (e as Error).message }; }
});

ipcMain.handle("session:save", (_e, name: string, markdown: string) => {
  const file = path.join(sessionsDir(), `${name.replace(/[^\w -]/g, "")}.md`); // name comes from the page: keep it a plain filename
  fs.mkdirSync(sessionsDir(), { recursive: true });
  fs.writeFileSync(file, markdown);
  return file;
});

ipcMain.handle("screenshot", async () => {
  const d = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const scale = Math.min(d.scaleFactor, 1.5);
  const srcs = await desktopCapturer.getSources({ types: ["screen"], thumbnailSize: { width: Math.round(d.size.width * scale), height: Math.round(d.size.height * scale) } });
  const src = srcs.find(s => s.display_id === String(d.id)) ?? srcs[0];
  if (!src) return null;
  // 1600 px wide is plenty to read code, and smaller images make vision models answer faster.
  const img = src.thumbnail.getSize().width > 1600 ? src.thumbnail.resize({ width: 1600, quality: "good" }) : src.thumbnail;
  return img.toPNG().toString("base64"); // the overlay itself is excluded thanks to content protection
});

// ---------------- start ----------------

app.whenReady().then(() => {
  app.dock?.hide();
  enableLoopback();
  createOverlay();
  applyShortcuts();
  warmUp();
  if (!getSettings().setupDone) win.webContents.once("did-finish-load", () => send("open-setup"));
});
app.on("will-quit", () => { globalShortcut.unregisterAll(); stopLocalStt(); });
app.on("window-all-closed", () => app.quit());
