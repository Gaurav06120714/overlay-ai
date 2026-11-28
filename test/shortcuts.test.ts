import { test } from "node:test";
import assert from "node:assert/strict";
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { toAccelerator, prettyAccelerator } = require("../../renderer/shortcuts.js");

const key = (code: string, mods: Partial<Record<"metaKey" | "ctrlKey" | "altKey" | "shiftKey", boolean>> = {}, k = code) =>
  ({ code, key: k, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...mods });

test("Option+Space and Control+Space record as Electron accelerators", () => {
  assert.equal(toAccelerator(key("Space", { altKey: true }, " ")), "Alt+Space");
  assert.equal(toAccelerator(key("Space", { ctrlKey: true }, " ")), "Control+Space");
});

test("letters use the physical key, even when Option changes the character", () => {
  assert.equal(toAccelerator(key("KeyK", { metaKey: true, shiftKey: true }, "K")), "Command+Shift+K");
  assert.equal(toAccelerator(key("KeyP", { altKey: true }, "π")), "Alt+P");
  assert.equal(toAccelerator(key("Digit1", { ctrlKey: true, metaKey: true }, "1")), "Command+Control+1");
});

test("arrows, Enter and punctuation map to accelerator names", () => {
  assert.equal(toAccelerator(key("Enter", { metaKey: true })), "Command+Enter");
  assert.equal(toAccelerator(key("ArrowLeft", { ctrlKey: true, metaKey: true })), "Command+Control+Left");
  assert.equal(toAccelerator(key("Comma", { metaKey: true, shiftKey: true }, "<")), "Command+Shift+,");
});

test("ignored: modifiers alone, bare keys, Shift+letter; Escape cancels; Backspace clears", () => {
  assert.equal(toAccelerator(key("AltLeft", { altKey: true }, "Alt")), null);
  assert.equal(toAccelerator(key("KeyA", {}, "a")), null);
  assert.equal(toAccelerator(key("KeyA", { shiftKey: true }, "A")), null);
  assert.equal(toAccelerator(key("Escape")), null);
  assert.equal(toAccelerator(key("Backspace")), "");
  assert.equal(toAccelerator(key("F5")), "F5"); // function keys may stand alone
});

test("labels use Mac symbols in Apple's modifier order", () => {
  assert.equal(prettyAccelerator("Alt+Space"), "⌥Space");
  assert.equal(prettyAccelerator("Control+Space"), "⌃Space");
  assert.equal(prettyAccelerator("CommandOrControl+Shift+,"), "⇧⌘,");
  assert.equal(prettyAccelerator("Control+Command+Left"), "⌃⌘←");
  assert.equal(prettyAccelerator("CommandOrControl+Alt+Enter"), "⌥⌘↵");
  assert.equal(prettyAccelerator(""), "off");
});
