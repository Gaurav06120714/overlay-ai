import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { canonical, carbonToAccelerator, cocoaToAccelerator, knownShortcuts } from "../electron/conflicts";

test("accelerators compare the same however they're written", () => {
  assert.equal(canonical("CommandOrControl+Shift+p"), "Command+Shift+P");
  assert.equal(canonical("Shift+Command+P"), "Command+Shift+P");
  assert.equal(canonical("Option+Space"), "Alt+SPACE");
  assert.equal(canonical("Alt+Space"), canonical("Option+space"));
  assert.equal(canonical("Command+Return"), canonical("CmdOrCtrl+Enter"));
});

test("ChatGPT's stored shortcuts (Carbon format) decode to accelerators", () => {
  assert.equal(carbonToAccelerator(49, 2048), "Alt+Space");          // its quick bar: ⌥Space
  assert.equal(carbonToAccelerator(18, 2560), "Alt+Shift+1");        // its attached mode: ⇧⌥1
  assert.equal(carbonToAccelerator(49, 4096), "Control+Space");
  assert.equal(carbonToAccelerator(999, 0), null);
});

test("macOS system shortcuts (Cocoa format) decode to accelerators", () => {
  assert.equal(cocoaToAccelerator(49, 1048576), "Command+Space");     // Spotlight
  assert.equal(cocoaToAccelerator(49, 262144), "Control+Space");      // previous input source
  assert.equal(cocoaToAccelerator(49, 786432), "Control+Alt+Space");  // next input source
});

test("live: reads this Mac's ChatGPT shortcut if the ChatGPT app is set up", t => {
  let raw: string;
  try { raw = execFileSync("defaults", ["read", "com.openai.chat", "KeyboardShortcuts_toggleLauncher"], { stdio: ["ignore", "pipe", "ignore"] }).toString(); }
  catch { return t.skip("ChatGPT app shortcut not set on this Mac"); }
  const { carbonKeyCode, carbonModifiers } = JSON.parse(raw);
  const expected = canonical(carbonToAccelerator(carbonKeyCode, carbonModifiers)!);
  assert.equal(knownShortcuts()[expected], "ChatGPT quick bar");
});
