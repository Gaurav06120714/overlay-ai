import { app, safeStorage } from "electron";
import fs from "node:fs";
import path from "node:path";

export type Provider = "ollama" | "claude" | "cloud";
export type CloudPreset = "gemini" | "groq" | "openrouter" | "openai";
export type Stt = "local" | "speechmatics" | "off";
export type Mode = "general" | "coding" | "behavioral";

export type Action = "toggle" | "answer" | "screenshot" | "chat" | "hidden" | "prev" | "next" | "mute";
export type Shortcuts = Record<Action, string>; // Electron accelerators, "" = turned off

/** "toggle" works all the time; the rest only while an interview is running, so they never get in the way otherwise. */
export const ALWAYS_ON: Action[] = ["toggle"];

export const DEFAULT_SHORTCUTS: Shortcuts = {
  toggle: "Control+Space", // ⌥Space is the ChatGPT app's quick bar, so default to ⌃Space
  answer: "CommandOrControl+Enter",
  screenshot: "CommandOrControl+Alt+Enter",
  chat: "CommandOrControl+Shift+Space",
  hidden: "CommandOrControl+Shift+P",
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
  position?: { x: number; y: number };
}

export type KeyName = "anthropic" | "gemini" | "groq" | "openrouter" | "openai" | "speechmatics";
export const KEY_NAMES: KeyName[] = ["anthropic", "gemini", "groq", "openrouter", "openai", "speechmatics"];

const VERSION = 2;
const DEFAULTS: Settings = {
  version: VERSION,
  shortcuts: DEFAULT_SHORTCUTS,
  name: "",
  role: "",
  company: "",
  resumeFile: "",
  provider: "ollama",
  ollamaModel: "qwen2.5-coder:7b",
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
  speakQuestions: true,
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
      cache = { ...DEFAULTS, ...saved, shortcuts, version: VERSION };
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
