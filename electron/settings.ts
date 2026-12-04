import { app, safeStorage } from "electron";
import fs from "node:fs";
import path from "node:path";

export type Provider = "ollama" | "claude" | "cloud";
// "overlay": overlayai.dev's free AI (several free providers behind one endpoint), signed in with Google, no key.
export type CloudPreset = "overlay" | "gemini" | "groq" | "openrouter" | "openai";
export type Stt = "local" | "speechmatics" | "off";
export type Mode = "general" | "coding" | "behavioral";

export type Action = "toggle" | "answer" | "screenshot" | "chat" | "hidden" | "prev" | "next" | "mute";
export type Shortcuts = Record<Action, string>; // Electron accelerators, "" = turned off

/** "toggle" works all the time; the rest only while an interview is running, so they never get in the way otherwise. */
export const ALWAYS_ON: Action[] = ["toggle"];

export const DEFAULT_SHORTCUTS: Shortcuts = {
  toggle: "Control+Space", // ⌥Space is the ChatGPT app's quick bar, so default to ⌃Space
  answer: "Control+Enter",        // not ⌘↵: CoderPad, LeetCode and HackerRank use ⌘↵ to run code
  screenshot: "CommandOrControl+Alt+Enter",
  chat: "CommandOrControl+Shift+Space",
  hidden: "Control+Command+H",    // not ⇧⌘P: that's VS Code's command palette, and pressing it would show Overlay in the share
  prev: "Control+Command+Left",
  next: "Control+Command+Right",
  mute: "Control+Command+M",
};

export interface Settings {
  version: number;
  shortcuts: Shortcuts;
  name: string;
  role: string;
  company: string;
  resumeFile: string;
  provider: Provider;
  ollamaModel: string;
  ollamaVisionModel: string;
  claudeModel: string;
  cloudPreset: CloudPreset;
  cloudModel: string;
  stt: Stt;
  mode: Mode;
  opacity: number;
  hiddenFromCapture: boolean;
  showTray: boolean;
  resume: string;
  jobDescription: string;
  /** Answer as soon as the other side finishes a question, without pressing the answer key. */
  autoAnswer: boolean;
  /** "Likely questions" generated from the resume and job description (Markdown). Practice asks these first. */
  prep: string;
  /** Practice: read the interviewer's questions out loud. */
  speakQuestions: boolean;
  /** Look for a new version on GitHub at launch and every few hours. */
  checkUpdates: boolean;
  /** Signed in: send practice scores and interview recaps (not transcripts) to the overlayai.dev account. */
  syncSessions: boolean;
  /** Anonymous usage stats (counts, timings, model names; never content). See electron/telemetry.ts. */
  shareUsage: boolean;
  /** Spoken language for transcription: "en", "auto" (detect) or a whisper language code such as "hi" or "te". */
  language: string;
  /** Answer in the language the interviewer used, instead of English. */
  answerInTheirLanguage: boolean;
  /** Multilingual speech model: "better" (small, 488 MB, much better for Indian languages) or "standard" (base, 148 MB). */
  speechQuality: "standard" | "better" | "best";
  /** The version that ran last time ("" on a new install): a different one means Overlay was just updated. */
  lastRunVersion: string;
  /** The newest version we've already sent a "new version" notification for, so each one is announced once. */
  notifiedVersion: string;
  /** Use the problem the browser extension sends (from the open coding tab or selected text). */
  useBrowser: boolean;
  /** Pairing key the browser extension must send; made once, can be renewed in General. */
  bridgeKey: string;
  /** "Your solved problems": address of the user's coding-practice server (token is in the Keychain as "library"). */
  libraryUrl: string;
  /** Use their own past solutions and practice record in answers. */
  useLibrary: boolean;
  /** Moved once from the old default coding model to the general one (answers about the candidate were invented). */
  movedToGeneralModel: boolean;
  /** The overlayai.dev account the app is signed in with (its token is the "library" key). */
  account: { name: string; email: string; handle: string; picture: string } | null;
  position?: { x: number; y: number };
  /** The interview popup's size, after you resize it. */
  popupSize?: { width: number; height: number };
  /** The main window's last size and place, and whether it was full screen or maximized. */
  homeBounds?: { x: number; y: number; width: number; height: number };
  homeState?: "normal" | "maximized" | "fullscreen";
}

export type KeyName = "anthropic" | "gemini" | "groq" | "openrouter" | "openai" | "speechmatics" | "library";
export const KEY_NAMES: KeyName[] = ["anthropic", "gemini", "groq", "openrouter", "openai", "speechmatics", "library"];

const VERSION = 3;
const DEFAULTS: Settings = {
  version: VERSION,
  shortcuts: DEFAULT_SHORTCUTS,
  name: "",
  role: "",
  company: "",
  resumeFile: "",
  provider: "ollama",
  ollamaModel: "qwen2.5:7b",
  ollamaVisionModel: "gemma3:4b",
  claudeModel: "claude-opus-5-5",
  cloudPreset: "gemini",
  cloudModel: "",
  stt: "local",
  mode: "general",
  opacity: 0.85,
  hiddenFromCapture: true,
  showTray: true,
  resume: "",
  jobDescription: "",
  autoAnswer: true,
  prep: "",
  speakQuestions: false, // a voice starting on its own surprised people; one click turns it on
  checkUpdates: true,
  syncSessions: true,
  shareUsage: true,
  language: "en",
  answerInTheirLanguage: false,
  speechQuality: "better",
  lastRunVersion: "",
  notifiedVersion: "",
  useBrowser: true,
  bridgeKey: "",
  libraryUrl: "",
  useLibrary: true,
  movedToGeneralModel: false,
  account: null,
};

const file = () => path.join(app.getPath("userData"), "settings.json");
const keysFile = () => path.join(app.getPath("userData"), "keys.bin");

let cache: Settings | undefined;

export function getSettings(): Settings {
  if (!cache) {
    try {
      const saved = JSON.parse(fs.readFileSync(file(), "utf8"));
      const shortcuts = { ...DEFAULT_SHORTCUTS, ...saved.shortcuts }; // new actions get defaults
      for (const k of Object.keys(shortcuts)) if (!(k in DEFAULT_SHORTCUTS)) delete shortcuts[k]; // drop removed actions
      // v1 defaulted to ⌥Space, which also opens the ChatGPT app's quick bar: move existing installs to ⌃Space once.
      if ((saved.version ?? 1) < 2 && shortcuts.toggle === "Alt+Space") shortcuts.toggle = DEFAULT_SHORTCUTS.toggle;
      // v2 defaults clashed with coding sites (⌘↵ runs code) and VS Code (⇧⌘P): move them once, keep custom keys.
      if ((saved.version ?? 1) < 3) {
        if (shortcuts.answer === "CommandOrControl+Enter") shortcuts.answer = DEFAULT_SHORTCUTS.answer;
        if (shortcuts.hidden === "CommandOrControl+Shift+P") shortcuts.hidden = DEFAULT_SHORTCUTS.hidden;
      }
      // Versions before 1.4.1 didn't record lastRunVersion: an existing settings file means it's an update, not a new install.
      cache = { ...DEFAULTS, ...saved, shortcuts, version: VERSION, lastRunVersion: saved.lastRunVersion ?? "older" };
    } catch { cache = { ...DEFAULTS }; }
  }
  return cache!;
}

export function updateSettings(patch: Partial<Settings>): Settings {
  cache = { ...getSettings(), ...patch };
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  fs.writeFileSync(file(), JSON.stringify(cache, null, 2));
  return cache;
}

// API keys never go into settings.json: they're encrypted with the macOS Keychain-backed safeStorage key.
function readKeys(): Partial<Record<KeyName, string>> {
  try { return JSON.parse(safeStorage.decryptString(fs.readFileSync(keysFile()))); }
  catch { return {}; }
}

export function getKey(name: KeyName): string {
  return readKeys()[name] ?? "";
}

export function setKey(name: KeyName, value: string) {
  if (!safeStorage.isEncryptionAvailable()) throw new Error("Keychain encryption is not available");
  const keys = { ...readKeys(), [name]: value.trim() };
  if (!keys[name]) delete keys[name];
  fs.mkdirSync(path.dirname(keysFile()), { recursive: true });
  fs.writeFileSync(keysFile(), safeStorage.encryptString(JSON.stringify(keys)), { mode: 0o600 });
}

/** Which keys are saved (never the values) so the settings page can show "saved". */
export function keyStatus(): Record<KeyName, boolean> {
  const keys = readKeys();
  return Object.fromEntries(KEY_NAMES.map(k => [k, !!keys[k]])) as Record<KeyName, boolean>;
}
