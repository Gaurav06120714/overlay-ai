import { app, safeStorage } from "electron";
import fs from "node:fs";
import path from "node:path";

export type Provider = "ollama" | "claude" | "cloud";
export type CloudPreset = "gemini" | "groq" | "openrouter";
export type Stt = "local" | "speechmatics" | "off";
export type Mode = "general" | "coding" | "behavioral";

export type Action = "toggle" | "answer" | "screenshot" | "chat" | "settings" | "hidden" | "prev" | "next" | "newSession";
export type Shortcuts = Record<Action, string>; // Electron accelerators, "" = turned off

export const DEFAULT_SHORTCUTS: Shortcuts = {
  toggle: "Alt+Space",
  answer: "CommandOrControl+Enter",
  screenshot: "CommandOrControl+Alt+Enter",
  chat: "CommandOrControl+Shift+Space",
  settings: "CommandOrControl+Shift+,",
  hidden: "CommandOrControl+Shift+P",
  prev: "Control+Command+Left",
  next: "Control+Command+Right",
  newSession: "Control+Command+N",
};

export interface Settings {
  setupDone: boolean;
  shortcuts: Shortcuts;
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
  position?: { x: number; y: number };
}

export type KeyName = "anthropic" | "gemini" | "groq" | "openrouter" | "speechmatics";
export const KEY_NAMES: KeyName[] = ["anthropic", "gemini", "groq", "openrouter", "speechmatics"];

const DEFAULTS: Settings = {
  setupDone: false,
  shortcuts: DEFAULT_SHORTCUTS,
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
};

const file = () => path.join(app.getPath("userData"), "settings.json");
const keysFile = () => path.join(app.getPath("userData"), "keys.bin");

let cache: Settings | undefined;

export function getSettings(): Settings {
  if (!cache) {
    try {
      const saved = JSON.parse(fs.readFileSync(file(), "utf8"));
      cache = { ...DEFAULTS, ...saved, shortcuts: { ...DEFAULT_SHORTCUTS, ...saved.shortcuts } }; // new actions get defaults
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
