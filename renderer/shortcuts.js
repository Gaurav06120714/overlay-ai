// Turns a key press into an Electron accelerator ("Command+Shift+K"), and accelerators into ⌘⇧K labels.
// Plain functions so they run in the page and in Node tests.

const CODE_KEYS = {
  Space: "Space", Enter: "Enter", NumpadEnter: "Enter", Tab: "Tab", Backspace: "Backspace", Delete: "Delete",
  ArrowLeft: "Left", ArrowRight: "Right", ArrowUp: "Up", ArrowDown: "Down",
  Home: "Home", End: "End", PageUp: "PageUp", PageDown: "PageDown",
  Comma: ",", Period: ".", Slash: "/", Semicolon: ";", Quote: "'", Backquote: "`", Backslash: "\\",
  BracketLeft: "[", BracketRight: "]", Minus: "-", Equal: "=",
};

/** Returns an accelerator for a keydown event, "" to clear (plain Backspace/Delete), or null to ignore/cancel. */
function toAccelerator(e) {
  if (["Meta", "Control", "Alt", "Shift", "CapsLock", "Fn"].includes(e.key)) return null; // still holding modifiers
  if (e.code === "Escape") return null;
  const mods = [e.metaKey && "Command", e.ctrlKey && "Control", e.altKey && "Alt", e.shiftKey && "Shift"].filter(Boolean);
  if (!mods.length && (e.code === "Backspace" || e.code === "Delete")) return "";
  let key = CODE_KEYS[e.code];
  if (!key && /^Key[A-Z]$/.test(e.code)) key = e.code.slice(3);
  if (!key && /^Digit[0-9]$/.test(e.code)) key = e.code.slice(5);
  if (!key && /^F([1-9]|1[0-9]|2[0-4])$/.test(e.code)) key = e.code;
  if (!key) return null;
  if (!mods.length && !/^F\d+$/.test(key)) return null; // a bare key would hijack normal typing everywhere
  if (mods.length === 1 && mods[0] === "Shift" && !/^F\d+$/.test(key)) return null; // Shift+letter is just a capital
  return [...mods, key].join("+");
}

const SYMBOLS = [
  [/CommandOrControl|CmdOrCtrl|Command|Cmd|Meta/g, "⌘"], [/Control|Ctrl/g, "⌃"], [/Alt|Option/g, "⌥"], [/Shift/g, "⇧"],
  [/Enter|Return/g, "↵"], [/Backspace/g, "⌫"], [/Left/g, "←"], [/Right/g, "→"], [/Up/g, "↑"], [/Down/g, "↓"],
];

/** "Control+Command+Left" → "⌃⌘←" ; "Alt+Space" → "⌥Space". */
function prettyAccelerator(accel) {
  if (!accel) return "off";
  const parts = accel.split("+");
  const order = ["Control", "Ctrl", "Alt", "Option", "Shift", "Command", "Cmd", "CommandOrControl", "CmdOrCtrl", "Meta"];
  parts.sort((a, b) => (order.includes(a) ? order.indexOf(a) : 99) - (order.includes(b) ? order.indexOf(b) : 99)); // Apple order: ⌃⌥⇧⌘
  return parts.map(p => SYMBOLS.reduce((s, [re, sym]) => s.replace(re, sym), p)).join("");
}

if (typeof module !== "undefined") module.exports = { toAccelerator, prettyAccelerator };
