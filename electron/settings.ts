import { app, safeStorage } from "electron";
import fs from "node:fs";
import path from "node:path";

export type Provider = "ollama" | "claude" | "cloud";
// "overlay": overlayai.dev's free AI (several free providers behind one endpoint), signed in with Google, no key.
export type CloudPreset = "overlay" | "gemini" | "groq" | "openrouter" | "openai";
export type Stt = "local" | "speechmatics" | "off";
export type Mode = "general" | "coding" | "behavioral" | "system_design" | "hr";

export interface Settings {
  version: number;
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
  showTray: boolean;
  resume: string;
  jobDescription: string;
  /** Mock interview: how long, how hard, and the interviewer's voice. */
  roomMinutes: 15 | 30 | 45;
  roomDifficulty: "friendly" | "normal" | "tough";
  roomVoice: "female" | "male" | "panel";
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
  /** "Your solved problems": address of the user's coding-practice server (token is in the Keychain as "library"). */
  libraryUrl: string;
  /** Use their own past solutions and practice record in answers. */
  useLibrary: boolean;
  /** Moved once from the old default coding model to the general one (answers about the candidate were invented). */
  movedToGeneralModel: boolean;
  /** The overlayai.dev account the app is signed in with (its token is the "library" key). */
  account: { name: string; email: string; handle: string; picture: string } | null;
  /** The main window's last size and place, and whether it was full screen or maximized. */
  homeBounds?: { x: number; y: number; width: number; height: number };
  homeState?: "normal" | "maximized" | "fullscreen";
}

export type KeyName = "anthropic" | "gemini" | "groq" | "openrouter" | "openai" | "speechmatics" | "library";
export const KEY_NAMES: KeyName[] = ["anthropic", "gemini", "groq", "openrouter", "openai", "speechmatics", "library"];

const VERSION = 4;
// Settings of the removed interview popup (1.9.0): dropped from settings.json on the next save.
const REMOVED = ["shortcuts", "opacity", "hiddenFromCapture", "autoAnswer", "useBrowser", "bridgeKey", "position", "popupSize"];
const DEFAULTS: Settings = {
  version: VERSION,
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
  showTray: true,
  resume: "",
  jobDescription: "",
  roomMinutes: 15,
  roomDifficulty: "normal",
  roomVoice: "female",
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
      for (const k of REMOVED) delete saved[k];
      // Versions before 1.4.1 didn't record lastRunVersion: an existing settings file means it's an update, not a new install.
      cache = { ...DEFAULTS, ...saved, version: VERSION, lastRunVersion: saved.lastRunVersion ?? "older" };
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
