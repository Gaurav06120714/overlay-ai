import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { isNewer, currentBundle, installFromDmg, removeOldBundle, latestRelease, latestFromPage } from "../electron/update";

test("version comparison", () => {
  assert.equal(isNewer("1.4.0", "1.3.1"), true);
  assert.equal(isNewer("v1.10.0", "1.9.9"), true, "numbers, not text: 10 > 9");
  assert.equal(isNewer("1.3.1", "1.3.1"), false);
  assert.equal(isNewer("1.3.0", "1.3.1"), false);
  assert.equal(isNewer("2.0", "1.9.9"), true);
  assert.equal(isNewer("1.5.0-beta.1", "1.4.0"), false, "pre-releases are never offered");
});

test("finds the installed .app from the running executable", () => {
  assert.equal(currentBundle("/Applications/Overlay.app/Contents/MacOS/Overlay"), "/Applications/Overlay.app");
  assert.equal(currentBundle("/Users/x/overlay-app/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron"),
    "/Users/x/overlay-app/node_modules/electron/dist/Electron.app");
  assert.equal(currentBundle("/usr/local/bin/node"), null);
});

test("live: GitHub reports the latest release with its DMG", async t => {
  const rel = await latestRelease();
  if (!rel) return t.skip("GitHub not reachable");
  assert.match(rel.version, /^\d+\.\d+\.\d+$/);
  assert.match(rel.dmg, /^https:\/\/github\.com\/.+\/Overlay\.dmg$/);
  assert.ok(rel.size > 50_000_000, "the DMG is the real app, not a stub");
});

test("live: without the API (rate-limited network) the release page still finds the latest DMG", async t => {
  const rel = await latestFromPage().catch(() => null);
  if (!rel) return t.skip("GitHub not reachable");
  assert.match(rel.version, /^\d+\.\d+\.\d+$/);
  assert.match(rel.dmg, /\/releases\/download\/v[\d.]+\/Overlay\.dmg$/);
  assert.ok(rel.size > 50_000_000, "the size comes from the real download");
});

// Installs the freshly built DMG over a fake "installed" app in a temp folder: never touches /Applications.
const DMG = path.join(__dirname, "../../release/Overlay.dmg");
test("live: installs from the DMG, and a wrong version leaves the old app in place", async t => {
  if (!fs.existsSync(DMG)) return t.skip("no release/Overlay.dmg (run npm run dmg)");
  const version = JSON.parse(fs.readFileSync(path.join(__dirname, "../../package.json"), "utf8")).version;
  const apps = fs.mkdtempSync(path.join(os.tmpdir(), "overlay-apps-"));
  const bundle = path.join(apps, "Overlay.app");
  fs.mkdirSync(path.join(bundle, "Contents"), { recursive: true });
  fs.writeFileSync(path.join(bundle, "Contents", "old.txt"), "the old app");
  try {
    await assert.rejects(installFromDmg(DMG, bundle, "0.0.1"), /expected 0\.0\.1/);
    assert.ok(fs.existsSync(path.join(bundle, "Contents", "old.txt")), "the old app is untouched when the check fails");

    await installFromDmg(DMG, bundle, version);
    const got = execFileSync("defaults", ["read", path.join(bundle, "Contents", "Info.plist"), "CFBundleShortVersionString"]).toString().trim();
    assert.equal(got, version);
    assert.ok(fs.existsSync(`${bundle}.old`), "the old copy waits until the next launch");
    removeOldBundle(bundle);
    assert.ok(!fs.existsSync(`${bundle}.old`));
  } finally { fs.rmSync(apps, { recursive: true, force: true }); }
});
