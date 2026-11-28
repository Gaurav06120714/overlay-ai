// Finds shortcuts other apps already use, so Overlay can warn before taking them.
// macOS lets two apps register the same hotkey (both fire), so Electron's register() can't detect these.
import { execFileSync } from "node:child_process";
import os from "node:os";
import path from "node:path";

// Carbon / macOS virtual key codes → accelerator key names (the ones people use for shortcuts).
const KEYCODES: Record<number, string> = {
  0: "A", 1: "S", 2: "D", 3: "F", 4: "H", 5: "G", 6: "Z", 7: "X", 8: "C", 9: "V", 11: "B", 12: "Q", 13: "W", 14: "E",
  15: "R", 16: "Y", 17: "T", 18: "1", 19: "2", 20: "3", 21: "4", 22: "6", 23: "5", 25: "9", 26: "7", 28: "8", 29: "0",
  31: "O", 32: "U", 34: "I", 35: "P", 37: "L", 38: "J", 40: "K", 45: "N", 46: "M", 36: "Enter", 48: "Tab", 49: "Space",
  51: "Backspace", 43: ",", 47: ".", 44: "/", 123: "Left", 124: "Right", 125: "Down", 126: "Up",
};

/** Canonical form for comparing: "CommandOrControl+Shift+p" and "Shift+Command+P" → "Command+Shift+P". */
export function canonical(accel: string): string {
  const parts = accel.split("+").map(p => p.trim());
  const key = parts.pop()!.toUpperCase().replace(/^RETURN$/, "ENTER");
  const mods = new Set(parts.map(m => ({ CommandOrControl: "Command", CmdOrCtrl: "Command", Cmd: "Command", Meta: "Command", Ctrl: "Control", Option: "Alt" } as Record<string, string>)[m] ?? m));
  return [...["Command", "Control", "Alt", "Shift"].filter(m => mods.has(m)), key].join("+");
}

/** Carbon modifier flags (cmdKey 256, shiftKey 512, optionKey 2048, controlKey 4096), as the ChatGPT app stores them. */
export function carbonToAccelerator(keyCode: number, mods: number): string | null {
  const key = KEYCODES[keyCode];
  if (!key) return null;
  return [mods & 256 && "Command", mods & 4096 && "Control", mods & 2048 && "Alt", mods & 512 && "Shift", key].filter(Boolean).join("+");
}

/** NSEvent modifier flags (shift 1<<17, control 1<<18, option 1<<19, command 1<<20), as macOS stores system shortcuts. */
export function cocoaToAccelerator(keyCode: number, mods: number): string | null {
  const key = KEYCODES[keyCode];
  if (!key) return null;
  return [mods & 1048576 && "Command", mods & 262144 && "Control", mods & 524288 && "Alt", mods & 131072 && "Shift", key].filter(Boolean).join("+");
}

const SYSTEM: Record<string, { name: string; default: [number, number] }> = {
  "60": { name: "macOS: previous keyboard language", default: [49, 262144] },
  "61": { name: "macOS: next keyboard language", default: [49, 786432] },
  "64": { name: "macOS: Spotlight", default: [49, 1048576] },
  "65": { name: "macOS: Finder search", default: [49, 1572864] },
};

/** Reads ChatGPT's and macOS's shortcuts. Returns canonical accelerator → who uses it. Never throws. */
export function knownShortcuts(): Record<string, string> {
  const found: Record<string, string> = {};
  const add = (accel: string | null, who: string) => { if (accel) found[canonical(accel)] = who; };

  for (const [k, who] of [["toggleLauncher", "ChatGPT quick bar"], ["toggleAttachedLauncher", "ChatGPT (attached)"]] as const) {
    try {
      const raw = execFileSync("defaults", ["read", "com.openai.chat", `KeyboardShortcuts_${k}`], { stdio: ["ignore", "pipe", "ignore"] }).toString();
      const { carbonKeyCode, carbonModifiers } = JSON.parse(raw);
      add(carbonToAccelerator(carbonKeyCode, carbonModifiers), who);
    } catch { /* ChatGPT not installed or shortcut not set */ }
  }

  let hotkeys: Record<string, { enabled?: boolean; value?: { parameters?: number[] } }> = {};
  try {
    const plist = path.join(os.homedir(), "Library/Preferences/com.apple.symbolichotkeys.plist");
    hotkeys = JSON.parse(execFileSync("plutil", ["-convert", "json", "-o", "-", plist], { stdio: ["ignore", "pipe", "ignore"] }).toString()).AppleSymbolicHotKeys ?? {};
  } catch { /* no customised system shortcuts: defaults apply */ }
  for (const [id, sys] of Object.entries(SYSTEM)) {
    const h = hotkeys[id];
    if (h && h.enabled === false) continue;
    const [, keyCode, mods] = h?.value?.parameters ?? [0, ...sys.default];
    add(cocoaToAccelerator(keyCode, mods), sys.name);
  }
  return found;
}
