import { app, BrowserWindow, ipcMain, screen, shell, Tray, Menu, nativeImage, clipboard, systemPreferences, dialog, Notification } from "electron";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { getSettings, updateSettings, setKey, getKey, keyStatus, KEY_NAMES, type Settings, type KeyName, type CloudPreset } from "./settings";
import { streamAnswer, ollamaModels, cloudModels, cloudKeyName, warmOllama, unloadOllama, pullOllama, deleteOllama, ollamaStatus, installOllama, startOllama, taskPrompt, roomPrompt, roomStage, panelSpeaker, nextMove, practiceMove, contextOf, CLOUD, LANGUAGES, RECAP_SYSTEM, type Task, type RoomTask } from "./ai";
import { startLocalStt, stopLocalStt, pushFrame, flushLocalStt, localSttStatus, modelDir, downloadSpeechModel, installWhisper, modelToDownload } from "./stt";
import { readResume, RESUME_TYPES } from "./resume";
import { keepOnScreen } from "./geometry";
import { latestRelease, isNewer, downloadDmg, installFromDmg, currentBundle, removeOldBundle, type Release } from "./update";
import { initTelemetry, track, trackAi } from "./telemetry";
import { startBridge, BRIDGE_PORT } from "./bridge";
import { loadLibrary, type Library } from "./library";
import { SITE, signInUrl, takeState, exchange, whoAmI, revoke } from "./account";
import { collect, push, type SyncState } from "./sync";
import { loadVoice, voiceReady, speak, Sentences, MODEL_MB, type VoiceName } from "./voice";
import { coachDigest, coachPrompt, parseCoach, coachBasis, coachHabit, type Coach, type CoachRound, type ReadinessResult } from "./coach";
import { reviewPrompt, parseReview, speakingStats, recapMarkdown, weakQuestions, type Review, type ReviewFile, type ReviewMeta } from "./review";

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
let room: BrowserWindow | undefined;      // the full-screen mock interview, only while one runs
let tray: Tray | undefined;
let quitting = false;
let answering: AbortController | undefined;
let interview: { started: number; file: string; leftRoom: number } | undefined;
const voiceDir = () => path.join(app.getPath("userData"), "voice");

const alive = (w?: BrowserWindow): w is BrowserWindow => !!w && !w.isDestroyed();
const toHome = (ch: string, ...a: unknown[]) => { if (alive(home)) home.webContents.send(ch, ...a); };
const toRoom = (ch: string, ...a: unknown[]) => { if (alive(room)) room.webContents.send(ch, ...a); };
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

// ================= mock interview room =================

/** The room fills the screen in kiosk mode: no Dock, no menu bar, no ⌘Tab, like a proctored interview.
 *  OVERLAY_NO_KIOSK=1 runs it as a normal window (development). Leaving is the room's own Leave button. */
function createRoom() {
  const kiosk = !process.env.OVERLAY_NO_KIOSK;
  room = new BrowserWindow({
    ...(kiosk ? { kiosk: true } : { width: 1200, height: 800 }),
    show: false, backgroundColor: "#F5F6F8", title: "Mock interview",
    webPreferences: { preload: path.join(__dirname, "preload.js"), autoplayPolicy: "no-user-gesture-required" },
  });
  logConsole(room, "room");
  room.loadFile(path.join(RENDERER, "room.html"));
  room.once("ready-to-show", () => { room?.show(); room?.focus(); app.focus({ steal: true }); });
  // Switching away is blocked in kiosk mode; anything that still takes focus (a notification, a system dialog) is
  // counted and shown in the session, the way a proctor would note it.
  room.on("blur", () => { if (interview) toRoom("left-room", ++interview.leftRoom); });
  room.on("close", e => { if (interview && !quitting) { e.preventDefault(); toRoom("request-end"); } });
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
function aiLabel(): { provider: string; model: string } {
  const s = getSettings();
  if (s.provider === "ollama") return { provider: "ollama", model: s.ollamaModel };
  if (s.provider === "claude") return { provider: "claude", model: s.claudeModel };
  return { provider: s.cloudPreset, model: s.cloudModel || s.cloudPreset };
}
function noteAi(feature: string, started: number, ok: boolean, chars: number, errorCode?: string) {
  const l = aiLabel();
  const latencyMs = Date.now() - started;
  track("ai_answer", { ...l, latencyMs, ok, feature });
  // Overlay cloud answers are counted on the server already; don't count them twice.
  if (l.provider !== "overlay") trackAi({ ...l, ok, latencyMs, tokensOut: Math.ceil(chars / 4), feature, errorCode });
}

function startInterview() {
  if (interview) { room?.show(); room?.focus(); return; }
  clearTimeout(unloadTimer);
  interview = { started: Date.now(), file: sessionFileName("Mock interview"), leftRoom: 0 };
  answersThisInterview = 0;
  { const s = getSettings(); track("interview_started", { ...aiLabel(), minutes: s.roomMinutes, difficulty: s.roomDifficulty, voice: s.roomVoice, language: s.language }); }
  home?.hide();
  createRoom();
  warmUp();
  refreshTray();
}

/** Ends the interview: the room (and with it the microphone) goes away, the main app comes back. */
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
  track("interview_completed", { durationSec: Math.round((Date.now() - interview.started) / 1000), answers: answersThisInterview, leftRoom: interview.leftRoom });
  interview = undefined;
  answering?.abort();
  stopLocalStt();
  scheduleUnload();
  if (alive(room)) room.destroy(); // also ends kiosk mode
  room = undefined;
  refreshTray();
  showHome();
  notifyUpdate(); // one that arrived during the interview
  scheduleSync();
  // Nothing said and nothing asked means no session file: don't point the main window at a missing one.
  toHome("interview-ended", fs.existsSync(path.join(sessionsDir(), file)) ? file : null);
}

/** Asks the room to confirm and save first (it calls interview:end). */
function requestEnd() {
  if (!alive(room)) return endInterview();
  room.show(); room.focus();
  toRoom("request-end");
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
    interview ? { label: "Leave mock interview…", click: requestEnd } : { label: "Start mock interview", click: () => { showHome(); toHome("go", "interview"); } },
    { type: "separator" },
    { label: "Quit Overlay", click: () => app.quit() },
  ]));
}

// ================= helpers =================

let warmed = "";
/** Loads the Ollama model at interview start, so the interviewer's first turn is quick.
 *  Only then: a local model holds 3–6 GB for 30 minutes once loaded, so opening Overlay must not load it. */
function warmUp() {
  const s = aiSettings();
  if (s.provider !== "ollama" || !interview || warmed === s.ollamaModel) return;
  warmed = s.ollamaModel;
  warmOllama(s.ollamaModel, "").then(ok => { if (!ok) warmed = ""; });
}

const permissions = () => ({ microphone: systemPreferences.getMediaAccessStatus("microphone") });

/** Session names come from the page: a bare file name ending in .md inside the sessions folder, nothing else. */
const safeName = (name: string) => {
  const base = path.basename(String(name));
  if (!/^[^/\\]+\.md$/.test(base)) throw new Error("Not a session file");
  return path.join(sessionsDir(), base);
};
const wrap = async <T>(fn: () => Promise<T>) => { try { return { ok: true as const, ...(await fn()) }; } catch (e) { return { ok: false as const, error: (e as Error).message }; } };

// ================= IPC: windows and settings =================

ipcMain.handle("quit", () => app.quit());
ipcMain.handle("restart", () => { app.relaunch(); app.exit(0); });
ipcMain.handle("copy", (_e, text: string) => clipboard.writeText(text));
ipcMain.handle("open-url", (_e, url: string) => { if (/^(https:\/\/|x-apple\.systempreferences:)/.test(url)) shell.openExternal(url); });

ipcMain.handle("settings:get", () => ({
  settings: getSettings(), keys: keyStatus(), cloud: CLOUD, localStt: localSttStatus(getSettings().language, getSettings().speechQuality), modelDir: modelDir(), languages: LANGUAGES,
  permissions: permissions(), interview: interview ? { started: interview.started } : null,
  voice: { ready: voiceReady(voiceDir()), mb: MODEL_MB },
  version: appVersion(), update, justUpdated,
}));
ipcMain.handle("settings:set", (_e, patch: Partial<Settings>) => {
  const s = updateSettings(patch);
  if (patch.showTray !== undefined) refreshTray();
  if (patch.syncSessions) scheduleSync(0);
  else if (patch.role !== undefined) scheduleSync();
  toHome("settings-changed", s);
  return s;
});
ipcMain.handle("key:set", (_e, name: KeyName, value: string) => {
  if (!KEY_NAMES.includes(name) || typeof value !== "string") throw new Error("Unknown key");
  setKey(name, value.slice(0, 500));
  return keyStatus();
});

ipcMain.handle("permissions:get", () => permissions());
ipcMain.handle("permissions:request", async () => {
  await systemPreferences.askForMediaAccess("microphone");
  return permissions();
});

// ================= IPC: mock interview =================

ipcMain.handle("interview:start", () => startInterview());
ipcMain.handle("interview:end", () => endInterview());

/** The interviewer's voice model: downloaded once (progress to the main window), then kept in memory. */
ipcMain.handle("voice:download", () => wrap(async () => {
  await loadVoice(voiceDir(), f => toHome("progress", "voice", f, ""));
  track("feature_used", { feature: "voice_download" });
  return {};
}));
/** A sample of a voice, for the main window's "Play sample" button. */
ipcMain.handle("voice:sample", (_e, voice: VoiceName | "panel") => wrap(async () => {
  await loadVoice(voiceDir(), f => toHome("progress", "voice", f, "")); // downloads it the first time
  if (voice !== "panel") return { audio: await speak(voiceDir(), voice === "male" ? "Hi, I'm Daniel. I'll be your interviewer today." : "Hi, I'm Maya. I'll be your interviewer today.", voice) };
  const a = await speak(voiceDir(), "Hi, I'm Maya from HR.", "female"), b = await speak(voiceDir(), "And I'm Daniel, an engineer on the team.", "male");
  const both = new Float32Array(a.length + 7200 + b.length); // 0.3 s between them
  both.set(a); both.set(b, a.length + 7200);
  return { audio: both };
}));

const INTERVIEWER: Record<VoiceName, string> = { female: "Maya", male: "Daniel" };
const PANEL = { hr: INTERVIEWER.female, tech: INTERVIEWER.male };
const voiceOf = (name: string): VoiceName => (name === INTERVIEWER.male ? "male" : "female");
ipcMain.handle("room:config", () => {
  const s = getSettings();
  return { name: s.name, role: s.role, company: s.company, minutes: s.roomMinutes, difficulty: s.roomDifficulty, voice: s.roomVoice,
    interviewer: s.roomVoice === "panel" ? `${PANEL.hr} and ${PANEL.tech}` : INTERVIEWER[s.roomVoice] ?? "Maya",
    panel: s.roomVoice === "panel" ? PANEL : null, started: interview?.started ?? Date.now() };
});
/** Gets the room ready: the voice model in memory and whisper listening. */
ipcMain.handle("room:prepare", e => wrap(async () => {
  const s = getSettings();
  await Promise.all([
    loadVoice(voiceDir(), f => toRoom("room:progress", f)),
    startLocalStt((who, text) => { if (!e.sender.isDestroyed()) e.sender.send("stt:text", who, text); }, s.language, s.speechQuality),
  ]);
  return {};
}));

/** Markdown and labels the model sometimes adds; the reply is spoken, so they'd be read out. */
const speakable = (s: string) => s.replace(/[*_#`>~]/g, "").replace(/^\s*(?:[-•]|\d+[.)])\s+/, "").replace(/^\s*(?:Interviewer|You|Maya|Daniel)\s*:\s*/i, "").trim();

/** The interviewer's next turn: the AI writes it, and each sentence is spoken as soon as it's complete, so the
 *  voice starts about a second after the candidate stops. Resolves once every sentence has been sent. */
ipcMain.handle("room:turn", async (_e, t: Pick<RoomTask, "turns" | "elapsedMin">) => {
  answering?.abort();
  const ac = (answering = new AbortController());
  const s = getSettings();
  const panel = s.roomVoice === "panel" ? PANEL : undefined;
  const MOVES_OK = ["probe", "deeper", "new_topic"];
  const task: RoomTask = { turns: (t.turns ?? []).slice(-60).map(x => ({ who: x.who === "candidate" ? "candidate" : "interviewer", text: String(x.text).slice(0, 4000), by: typeof x.by === "string" ? x.by.slice(0, 40) : undefined,
    move: MOVES_OK.includes(x.move as string) ? x.move : undefined })),
    elapsedMin: Number(t.elapsedMin) || 0, totalMin: s.roomMinutes, difficulty: s.roomDifficulty, interviewer: "", panel };
  const stage = roomStage(task);
  task.interviewer = panel ? panelSpeaker(stage, panel) : INTERVIEWER[s.roomVoice === "male" ? "male" : "female"];
  const voice = voiceOf(task.interviewer), speaker = task.interviewer;
  const t0 = Date.now(); let text = "";
  let chain: Promise<void> = Promise.resolve();
  const sentences = new Sentences(raw => {
    const line = speakable(raw);
    if (!line) return;
    chain = chain.then(async () => {
      if (ac.signal.aborted) return;
      let audio: Float32Array | null = null;
      try { audio = await speak(voiceDir(), line, voice); } catch (err) { console.warn("[voice]", (err as Error).message); } // the room falls back to the system voice
      if (!ac.signal.aborted) toRoom("room:say", line, audio, speaker);
    });
  });
  try {
    const by = await streamAnswer({ transcript: [], prompt: roomPrompt(task, aiSettings()) }, { settings: aiSettings(), key: getKey },
      piece => { text += piece; sentences.push(piece); }, ac.signal);
    sentences.end();
    await chain;
    if (interview) answersThisInterview++;
    noteAi("mock_interview", t0, true, text.length);
    return { ok: true, by, stage, speaker, move: nextMove(task.turns, stage), text: speakable(text.replace(/\s+/g, " ")) };
  } catch (err) {
    if (ac.signal.aborted) return { ok: false, cancelled: true };
    noteAi("mock_interview", t0, false, text.length, "error");
    return { ok: false, error: (err as Error).message };
  }
});
ipcMain.handle("room:save", (_e, markdown: string, meta?: ReviewMeta) => {
  if (!interview) return;
  fs.mkdirSync(sessionsDir(), { recursive: true });
  const file = path.join(sessionsDir(), interview.file);
  fs.writeFileSync(file, String(markdown));
  if (meta && Array.isArray(meta.answers)) writeReviewFile(file, { ...readReviewFile(file), meta: cleanMeta(meta) });
});

// The review data lives next to the session: "<session>.review.json" (see review.ts).
const reviewPath = (mdFile: string) => mdFile.replace(/\.md$/, ".review.json");
const readReviewFile = (mdFile: string): ReviewFile | null => { try { return JSON.parse(fs.readFileSync(reviewPath(mdFile), "utf8")); } catch { return null; } };
const writeReviewFile = (mdFile: string, r: ReviewFile) => fs.writeFileSync(reviewPath(mdFile), JSON.stringify(r, null, 1));
/** Only well-formed, size-limited fields from the page: this is written to disk. */
function cleanMeta(m: ReviewMeta): ReviewMeta {
  const n = (v: unknown, max: number) => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.min(max, v)) : 0);
  return {
    minutes: n(m.minutes, 120), difficulty: String(m.difficulty ?? "").slice(0, 20), voice: String(m.voice ?? "").slice(0, 20),
    leftRoom: n(m.leftRoom, 1000), elapsedSec: n(m.elapsedSec, 86400),
    answers: m.answers.slice(0, 60).map(a => ({ q: String(a?.q ?? "").slice(0, 2000), by: String(a?.by ?? "").slice(0, 40), a: String(a?.a ?? "").slice(0, 8000), sec: n(a?.sec, 3600) })),
  };
}

/** The review file of a session, plus the questions worth practising again. Null for sessions without one. */
ipcMain.handle("review:get", (_e, name: string) => {
  const r = readReviewFile(safeName(name));
  return r ? { ...r, weak: r.review ? weakQuestions(r.review, r.meta) : [] } : null;
});
/** Writes the review: the AI's JSON debrief (one retry if it isn't readable), saved with the speaking stats. The
 *  session's "## Recap" is written from it too, so the summary card, sync and the website keep working. */
ipcMain.handle("review:write", (_e, name: string) => wrap(async () => {
  const file = safeName(name);
  const rf = readReviewFile(file);
  if (!rf?.meta.answers.length) throw new Error("This interview has no answers to review.");
  const prompt = reviewPrompt(rf.meta, contextOf(aiSettings()), speakingStats(rf.meta.answers));
  const t0 = Date.now();
  let review: Review | null = null, lastErr: Error | null = null;
  for (let attempt = 0; attempt < 2 && !review; attempt++) {
    let text = "";
    try {
      const by = await streamAnswer({ transcript: [], prompt, json: true }, { settings: aiSettings(), key: getKey },
        t => { text += t; toHome("review:progress", text.length); }, new AbortController().signal);
      review = parseReview(text, rf.meta, by);
    } catch (e) { lastErr = e as Error; }
  }
  noteAi("review", t0, !!review, 0, review ? undefined : "error");
  if (!review) throw lastErr ?? new Error("The review failed.");
  writeReviewFile(file, { ...rf, review, done: review.roadmap.map(d => d.tasks.map(() => false)) });
  const { atime, mtime } = fs.statSync(file); // kept: the last save is when the call ended
  const md = fs.readFileSync(file, "utf8").split("\n## Recap\n")[0];
  fs.writeFileSync(file, `${md.trimEnd()}\n\n## Recap\n_${review.by}_\n\n${recapMarkdown(review, rf.meta)}\n`);
  fs.utimesSync(file, atime, mtime);
  track("feature_used", { feature: "review", score: review.score, verdict: review.verdict });
  scheduleSync();
  return { review, weak: weakQuestions(review, rf.meta) };
}));
/** Ticks a roadmap task. */
ipcMain.handle("review:check", (_e, name: string, day: number, task: number, on: boolean) => {
  const file = safeName(name), rf = readReviewFile(file);
  if (!rf?.review || !rf.done?.[day] || typeof rf.done[day][task] !== "boolean") return false;
  rf.done[day][task] = !!on;
  writeReviewFile(file, rf);
  scheduleSync();
  return true;
});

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

// Prep and practice (main window): likely questions, the AI interviewer's next question, feedback on an answer.
let tasking: AbortController | undefined;
ipcMain.handle("ai:task", async (e, task: Task) => {
  tasking?.abort();
  const ac = (tasking = new AbortController());
  let text = "";
  const t0 = Date.now();
  try {
    const by = await streamAnswer({ transcript: [], prompt: taskPrompt(task, aiSettings()), json: task.kind === "feedback" }, { settings: aiSettings(), key: getKey },
      t => { text += t; if (!ac.signal.aborted && !e.sender.isDestroyed()) e.sender.send("task:chunk", t); }, ac.signal);
    if (task.kind === "prep") updateSettings({ prep: text.trim() });
    noteAi(`practice_${task.kind}`, t0, true, text.length);
    return { ok: true, by, text: text.trim(), ...(task.kind === "question" ? { move: practiceMove(task.last, task.followUps ?? 0) } : {}) };
  } catch (err) {
    if (!ac.signal.aborted) noteAi(`practice_${task.kind}`, t0, false, text.length, "error");
    return ac.signal.aborted ? { ok: false, cancelled: true } : { ok: false, error: (err as Error).message };
  }
});

// ================= IPC: transcription =================

// Text goes back to the window that started listening (the main window while practising; the room starts its own).
ipcMain.handle("stt:start-local", e => wrap(async () => {
  const s = getSettings();
  await startLocalStt((who, text) => { if (!e.sender.isDestroyed()) e.sender.send("stt:text", who, text); }, s.language, s.speechQuality);
  return {};
}));
ipcMain.on("stt:frame", (_e, who: "me" | "them", buf: ArrayBuffer) => pushFrame(who, buf));
ipcMain.handle("stt:flush", () => flushLocalStt());
ipcMain.handle("stt:stop-local", () => stopLocalStt());
ipcMain.handle("stt:download-model", () => wrap(async () => {
  const { language, speechQuality } = getSettings();
  await downloadSpeechModel(f => toHome("progress", "speech", f, ""), modelToDownload(language, speechQuality));
  return { status: localSttStatus(language, speechQuality) };
}));
ipcMain.handle("stt:install-whisper", () => wrap(async () => { await installWhisper(line => toHome("progress", "whisper", -1, line)); return { status: localSttStatus(getSettings().language, getSettings().speechQuality) }; }));

// ================= IPC: sessions =================

ipcMain.handle("sessions:list", () => {
  try {
    return fs.readdirSync(sessionsDir()).filter(f => f.endsWith(".md"))
      .map(f => ({ name: f, mtime: fs.statSync(path.join(sessionsDir(), f)).mtimeMs }))
      .sort((a, b) => b.mtime - a.mtime);
  } catch { return []; }
});
// Practice history (scores and answer times over time) for the progress chart.
// gaps: what the grader said was missing or wrong (kept on this Mac, not synced); words/wpm/fillers: spoken answers only.
type PracticeRound = CoachRound;
type PracticeRun = { id: string; started: number; mode: string; rounds: PracticeRound[] };
const historyFile = () => path.join(app.getPath("userData"), "practice-history.json");
const readHistory = (): PracticeRun[] => { try { return JSON.parse(fs.readFileSync(historyFile(), "utf8")); } catch { return []; } };
/** Keeps only well-formed, size-limited fields from the page: this file is written to disk. */
function cleanRun(r: PracticeRun): PracticeRun | null {
  if (!r || typeof r.id !== "string" || !Array.isArray(r.rounds)) return null;
  const num = (n: unknown, max: number) => (typeof n === "number" && Number.isFinite(n) ? Math.max(0, Math.min(max, n)) : null);
  return {
    id: r.id.slice(0, 40), started: num(r.started, 1e14) ?? Date.now(), mode: ["general", "coding", "behavioral", "system_design", "hr"].includes(r.mode) ? r.mode : "general",
    rounds: r.rounds.slice(0, 200).map(x => {
      const gaps = Array.isArray(x?.gaps) ? x.gaps.filter(g => typeof g === "string" && g.trim()).slice(0, 6).map(g => g.slice(0, 160)) : [];
      const words = num(x?.words, 1e5), wpm = num(x?.wpm, 1000), fillers = num(x?.fillers, 1e5);
      return { question: String(x?.question ?? "").slice(0, 400), score: num(x?.score, 10), seconds: num(x?.seconds, 36000) ?? 0,
        ...(gaps.length ? { gaps } : {}), ...(words && wpm != null ? { words, wpm, fillers: fillers ?? 0 } : {}) };
    }),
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
// eslint-disable-next-line @typescript-eslint/no-require-imports
const Readiness = require("../../docs/readiness.js") as { readiness: (x: { answers: { mode: string; score: number; started: number }[]; mocks: { score: number; at: number }[]; role: string }) => ReadinessResult };
/** Everything the candidate has been scored on: practice history, mock interview reviews, and readiness from both. */
function performance() {
  const runs = readHistory();
  let files: string[] = [];
  try { files = fs.readdirSync(sessionsDir()).filter(f => f.endsWith(".review.json")); } catch { /* no sessions yet */ }
  const reviews = files.map(f => { try { return (JSON.parse(fs.readFileSync(path.join(sessionsDir(), f), "utf8")) as ReviewFile).review; } catch { return undefined; } })
    .filter((r): r is Review => typeof r?.score === "number");
  const answers = runs.flatMap(r => r.rounds.filter(x => typeof x.score === "number").map(x => ({ mode: r.mode, score: x.score as number, started: r.started })));
  const ready = Readiness.readiness({ answers, mocks: reviews.map(r => ({ score: r.score, at: r.at })), role: aiSettings().role });
  return { runs, reviews, ready, basis: coachBasis(runs, reviews) };
}
/** Readiness for the target role, from every graded practice answer and every reviewed mock interview. */
ipcMain.handle("readiness:get", () => performance().ready);

/** How grading went, for the admin's evaluation analytics: type, score, tries, readable or not, capped. No text. */
ipcMain.handle("eval:note", (_e, x: { mode?: string; ok?: boolean; count?: number; score?: number; kind?: string }) => {
  const mode = ["general", "coding", "behavioral", "system_design", "hr"].includes(String(x?.mode)) ? String(x.mode) : "general";
  track("answer_evaluated", { mode, ok: !!x?.ok, count: Math.min(5, Math.max(1, Number(x?.count) || 1)),
    ...(typeof x?.score === "number" ? { score: Math.max(0, Math.min(10, Math.round(x.score))) } : {}),
    ...(x?.kind === "capped" || x?.kind === "scored" ? { kind: x.kind } : {}) });
});
// The coach's plan is saved, and marked out of date once there are new results.
const coachFile = () => path.join(app.getPath("userData"), "coach.json");
ipcMain.handle("coach:get", () => {
  const { ready, basis } = performance();
  let coach: Coach | null = null;
  try { coach = JSON.parse(fs.readFileSync(coachFile(), "utf8")); } catch { /* none yet */ }
  return { coach, newResults: coach ? Math.max(0, basis - coach.basis) : 0, ready };
});
ipcMain.handle("coach:write", () => wrap(async () => {
  const { runs, reviews, ready, basis } = performance();
  const digest = coachDigest(runs, reviews, ready);
  if (!digest) throw new Error(ready.next);
  const settings = aiSettings(), { system, user } = coachPrompt(digest, contextOf(settings));
  const t0 = Date.now();
  let coach: Coach | null = null, lastErr: Error | null = null;
  for (let attempt = 0; attempt < 2 && !coach; attempt++) {
    let text = "";
    try {
      const by = await streamAnswer({ transcript: [], prompt: { system, user }, json: true }, { settings, key: getKey }, t => { text += t; }, new AbortController().signal);
      coach = parseCoach(text, by, basis, coachHabit(runs, reviews));
    } catch (e) { lastErr = e as Error; }
  }
  noteAi("coach", t0, !!coach, 0, coach ? undefined : "error");
  if (!coach) throw lastErr ?? new Error("The coach failed.");
  fs.writeFileSync(coachFile(), JSON.stringify(coach));
  track("feature_used", { feature: "coach" });
  return { coach };
}));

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
ipcMain.handle("sessions:trash", async (_e, name: string) => { // to the Trash, so it can be restored
  const file = safeName(name);
  if (fs.existsSync(reviewPath(file))) await shell.trashItem(reviewPath(file));
  await shell.trashItem(file);
});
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

// ================= your solved problems + sign-in =================

/** Settings for the AI, plus the practice record from "Your solved problems" when it's on. */
const aiSettings = () => {
  const s = getSettings();
  return { ...s, practiceRecord: s.useLibrary && library?.record ? library.record : "" };
};

let bridgeError = "";
function startSignInBridge() {
  startBridge({
    onError: e => { bridgeError = (e as NodeJS.ErrnoException).code === "EADDRINUSE" ? `Port ${BRIDGE_PORT} is in use by another app.` : e.message; },
    onAuth: finishSignIn,
  });
}

// Your coding-practice record from the account (strongest / least practised topics): practice asks about the weak ones.
let library: Library | null = null;
async function refreshLibrary() {
  const s = getSettings(), token = getKey("library");
  if (!s.libraryUrl || !token) { library = null; return; }
  try { library = await loadLibrary(s.libraryUrl, token); } catch { /* keep the last good copy */ }
}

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
    await refreshLibrary();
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
  const r = await push(SITE, token, s.account.email || s.account.handle, collect(sessionsDir(), readHistory()), state, fetch, s.role);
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
let justUpdated: { version: string } | null = null;
function noteVersion() {
  const s = getSettings(), v = appVersion();
  if (s.lastRunVersion === v) return;
  if (s.lastRunVersion) justUpdated = { version: v };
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

// ================= start =================

app.whenReady().then(() => {
  // Electron's default menu has View → Reload (⌘R), which wipes an interview in progress, and the developer tools.
  // The shipped app keeps only what people use: the app menu, Edit (copy and paste in the text boxes) and Window.
  if (app.isPackaged) Menu.setApplicationMenu(Menu.buildFromTemplate([{ role: "appMenu" }, { role: "editMenu" }, { role: "windowMenu" }]));
  initTelemetry({ enabled: () => getSettings().shareUsage !== false, token: () => (getSettings().account ? getKey("library") : ""), version: appVersion() });
  { const s = getSettings(); track("app_open", { arch: process.arch, ...aiLabel(), stt: s.stt, mode: s.mode }); }
  noteVersion();
  showHome();
  refreshTray();
  try { removeOldBundle(currentBundle(app.getPath("exe"))); } catch { /* not writable: harmless */ }
  setTimeout(() => checkUpdates(), 8000);                       // after startup, so it never slows the first window
  setInterval(() => checkUpdates(), 6 * 60 * 60 * 1000).unref();
  startSignInBridge();
  refreshLibrary();
  scheduleSync(15000); // anything recorded while offline or before this version
  moveToGeneralModel();
});
app.on("activate", showHome); // Dock icon click
app.on("before-quit", () => { quitting = true; });
app.on("will-quit", () => stopLocalStt());
