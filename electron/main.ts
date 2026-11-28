import { app, BrowserWindow, globalShortcut, ipcMain, desktopCapturer, screen, session, shell, Tray, Menu, nativeImage, clipboard } from "electron";
import fs from "node:fs";
import path from "node:path";
import { getSettings, updateSettings, setKey, keyStatus, type Settings, type KeyName, type CloudPreset } from "./settings";
import { streamAnswer, ollamaModels, cloudModels, CLOUD, type AskRequest } from "./ai";
import { startLocalStt, stopLocalStt, pushFrame, speechmaticsToken, localSttStatus, modelDir } from "./stt";

app.setName("Overlay"); // keeps settings in ~/Library/Application Support/Overlay for dev and packaged builds

let win: BrowserWindow;
let tray: Tray | undefined;
let answering: AbortController | undefined;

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
  if (!tray) { tray = new Tray(nativeImage.createEmpty()); tray.setTitle("◐"); tray.setToolTip("Overlay"); }
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: "Show / Hide   ⌘⇧H", click: toggleVisible },
    { label: "Hidden from screen share   ⌘⇧P", type: "checkbox", checked: s.hiddenFromCapture, click: i => setHidden(i.checked) },
    { label: "Settings…   ⌘⇧,", click: openSettings },
    { label: "Open saved sessions", click: () => { fs.mkdirSync(sessionsDir(), { recursive: true }); shell.openPath(sessionsDir()); } },
    { type: "separator" },
    { label: "Quit Overlay", click: () => app.quit() },
  ]));
}

// ---------------- system audio + hotkeys ----------------

// The page calls getDisplayMedia(); we answer with the screen plus loopback (system) audio.
function enableLoopback() {
  session.defaultSession.setDisplayMediaRequestHandler(async (_req, cb) => {
    const [src] = await desktopCapturer.getSources({ types: ["screen"] });
    cb(src ? { video: src, audio: "loopback" } : {});
  });
}

function registerHotkeys() {
  const step = 40;
  const move = (dx: number, dy: number) => () => { const [x, y] = win.getPosition(); win.setPosition(x + dx, y + dy); };
  const keys: Record<string, () => void> = {
    "CommandOrControl+Enter": () => send("hotkey", "answer"),
    "CommandOrControl+Alt+Enter": () => send("hotkey", "screenshot"),
    "CommandOrControl+Shift+Space": () => send("hotkey", "chat"),
    "Control+Command+Left": () => send("hotkey", "prev"),
    "Control+Command+Right": () => send("hotkey", "next"),
    "Control+Command+N": () => send("hotkey", "new-session"),
    "CommandOrControl+Shift+,": openSettings,
    "CommandOrControl+Shift+P": () => setHidden(!getSettings().hiddenFromCapture),
    "CommandOrControl+Shift+H": toggleVisible,
    "CommandOrControl+Shift+Up": move(0, -step),
    "CommandOrControl+Shift+Down": move(0, step),
    "CommandOrControl+Shift+Left": move(-step, 0),
    "CommandOrControl+Shift+Right": move(step, 0),
  };
  for (const [accel, fn] of Object.entries(keys)) {
    if (!globalShortcut.register(accel, fn)) console.warn(`hotkey taken by another app: ${accel}`);
  }
}

// ---------------- sessions ----------------

const sessionsDir = () => path.join(app.getPath("documents"), "Overlay Sessions");

// ---------------- IPC ----------------

ipcMain.handle("set-click-through", (_e, on: boolean) => win.setIgnoreMouseEvents(on, { forward: true }));
ipcMain.handle("set-focusable", (_e, on: boolean) => {
  win.setFocusable(on);
  if (on) { app.focus({ steal: true }); win.focus(); } else win.blur();
});
ipcMain.handle("quit", () => app.quit());
ipcMain.handle("copy", (_e, text: string) => clipboard.writeText(text));
ipcMain.handle("open-url", (_e, url: string) => { if (/^https:\/\//.test(url)) shell.openExternal(url); });

ipcMain.handle("settings:get", () => ({ settings: getSettings(), keys: keyStatus(), cloud: CLOUD, localStt: localSttStatus(), modelDir: modelDir() }));
ipcMain.handle("settings:set", (_e, patch: Partial<Settings>) => {
  const s = updateSettings(patch);
  if (patch.opacity !== undefined) win.setOpacity(s.opacity);
  if (patch.hiddenFromCapture !== undefined) win.setContentProtection(s.hiddenFromCapture);
  if (patch.showTray !== undefined || patch.hiddenFromCapture !== undefined) refreshTray();
  send("settings-changed", s);
  return s;
});
ipcMain.handle("key:set", (_e, name: KeyName, value: string) => { setKey(name, value); return keyStatus(); });
ipcMain.handle("models:ollama", async () => { try { return { ok: true, models: await ollamaModels() }; } catch { return { ok: false, models: [] }; } });
ipcMain.handle("models:cloud", async (_e, preset: CloudPreset) => {
  try { return { ok: true, models: await cloudModels(preset) }; } catch (e) { return { ok: false, models: [], error: (e as Error).message }; }
});

ipcMain.handle("ask", async (_e, req: AskRequest) => {
  answering?.abort(); // a new question cancels the one still streaming
  const ac = (answering = new AbortController());
  try {
    const by = await streamAnswer(req, t => { if (!ac.signal.aborted) send("answer:chunk", t); }, ac.signal);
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
ipcMain.handle("stt:stop-local", () => stopLocalStt());
ipcMain.handle("stt:speechmatics-token", async () => {
  try { return { ok: true, jwt: await speechmaticsToken() }; } catch (e) { return { ok: false, error: (e as Error).message }; }
});

ipcMain.handle("session:save", (_e, name: string, markdown: string) => {
  const file = path.join(sessionsDir(), `${name.replace(/[^\w -]/g, "")}.md`); // name comes from the page: keep it a plain filename
  fs.mkdirSync(sessionsDir(), { recursive: true });
  fs.writeFileSync(file, markdown);
  return file;
});

ipcMain.handle("screenshot", async () => {
  const d = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  // Half resolution: plenty for reading code, and much faster for local vision models.
  const size = { width: Math.round(d.size.width * Math.min(d.scaleFactor, 1.5)), height: Math.round(d.size.height * Math.min(d.scaleFactor, 1.5)) };
  const srcs = await desktopCapturer.getSources({ types: ["screen"], thumbnailSize: size });
  const src = srcs.find(s => s.display_id === String(d.id)) ?? srcs[0];
  return src ? src.thumbnail.toPNG().toString("base64") : null; // the overlay is excluded thanks to content protection
});

// ---------------- start ----------------

app.whenReady().then(() => {
  app.dock?.hide();
  enableLoopback();
  createOverlay();
  registerHotkeys();
  refreshTray();
});
app.on("will-quit", () => { globalShortcut.unregisterAll(); stopLocalStt(); });
app.on("window-all-closed", () => app.quit());
