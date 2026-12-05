// Update checker: asks GitHub for the latest release, downloads the DMG and installs it over the current app.
// Plain Node (no Electron imports) so tests can run it directly.
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);
export const RELEASES_API = "https://api.github.com/repos/Gaurav06120714/overlay-ai/releases/latest";

export interface Release { version: string; url: string; dmg: string; size: number; notes: string }

/** Is version a newer than b? ("1.10.0" > "1.9.2"; a leading "v" is ignored; pre-release tags never win). */
export function isNewer(a: string, b: string): boolean {
  const parse = (v: string) => v.replace(/^v/, "").split("-")[0].split(".").map(n => parseInt(n, 10) || 0);
  if (/-/.test(a.replace(/^v/, ""))) return false;
  const x = parse(a), y = parse(b);
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
}

const REPO_PAGE = "https://github.com/Gaurav06120714/overlay-ai/releases";

/** The latest published release, or null if GitHub can't be reached. */
export async function latestRelease(): Promise<Release | null> {
  try {
    const r = await fetch(RELEASES_API, { headers: { Accept: "application/vnd.github+json", "User-Agent": "Overlay-update-check" }, signal: AbortSignal.timeout(8000) });
    // The API allows 60 checks an hour per network without a login, shared by everyone behind one address (a
    // college or office Wi-Fi). Past that it says 403/429; the release page itself has no such limit.
    if (r.status === 403 || r.status === 429) return await latestFromPage();
    if (!r.ok) return null;
    const j = (await r.json()) as { tag_name: string; html_url: string; body?: string; assets: { name: string; browser_download_url: string; size: number }[] };
    const dmg = j.assets.find(a => a.name === "Overlay.dmg");
    if (!dmg) return null;
    const version = j.tag_name.replace(/^v/, "");
    return { version, url: j.html_url, dmg: dmg.browser_download_url, size: dmg.size, notes: (j.body ?? "").slice(0, 2000) };
  } catch { return null; }
}

/** Fallback without the API: /releases/latest redirects to the newest tag, and the DMG's size comes from the
 *  download itself. No release notes this way. */
export async function latestFromPage(): Promise<Release | null> {
  const ua = { "User-Agent": "Overlay-update-check" };
  const r = await fetch(`${REPO_PAGE}/latest`, { headers: ua, redirect: "manual", signal: AbortSignal.timeout(8000) });
  const tag = /\/releases\/tag\/([^/?#]+)$/.exec(r.headers.get("location") ?? "")?.[1];
  if (!tag) return null;
  const dmg = `${REPO_PAGE}/download/${tag}/Overlay.dmg`;
  const h = await fetch(dmg, { method: "HEAD", headers: ua, signal: AbortSignal.timeout(8000) });
  const size = Number(h.headers.get("content-length"));
  if (!h.ok || !size) return null;
  return { version: decodeURIComponent(tag).replace(/^v/, ""), url: `${REPO_PAGE}/tag/${tag}`, dmg, size, notes: "" };
}

/** Downloads the release DMG into ~/Downloads, checking it arrived complete. */
export async function downloadDmg(rel: Release, onProgress: (fraction: number) => void): Promise<string> {
  const dest = path.join(os.homedir(), "Downloads", `Overlay-${rel.version}.dmg`);
  const tmp = `${dest}.part`;
  const r = await fetch(rel.dmg, { headers: { "User-Agent": "Overlay-update-check" } });
  if (!r.ok || !r.body) throw new Error(`Download failed (${r.status}). Try again, or download it from overlayai.dev.`);
  const out = fs.createWriteStream(tmp);
  let done = 0;
  const reader = r.body.getReader();
  for (;;) {
    const { value, done: end } = await reader.read();
    if (end) break;
    done += value.length;
    if (!out.write(value)) await new Promise<void>(res => out.once("drain", () => res()));
    onProgress(done / rel.size);
  }
  await new Promise<void>((res, rej) => out.end((e?: Error | null) => (e ? rej(e) : res())));
  if (done !== rel.size) { fs.rmSync(tmp, { force: true }); throw new Error("The download was incomplete. Try again."); }
  fs.renameSync(tmp, dest);
  return dest;
}

/** The .app bundle this process runs from, e.g. /Applications/Overlay.app (null when run from source). */
export function currentBundle(exePath: string): string | null {
  const m = /^(.*?\.app)\/Contents\/MacOS\//.exec(exePath);
  return m ? m[1] : null;
}

/** Deletes the previous version left next to the app by an update (Overlay.app.old). */
export function removeOldBundle(bundle: string | null) {
  if (bundle) fs.rmSync(`${bundle}.old`, { recursive: true, force: true });
}

/** Copies Overlay.app out of the DMG over the installed app. The new copy is checked before the old one is removed. */
export async function installFromDmg(dmg: string, bundle: string, expectVersion: string): Promise<void> {
  const mount = fs.mkdtempSync(path.join(os.tmpdir(), "overlay-update-"));
  await run("hdiutil", ["attach", "-nobrowse", "-readonly", "-mountpoint", mount, dmg]);
  const staged = `${bundle}.update`, old = `${bundle}.old`;
  try {
    fs.rmSync(staged, { recursive: true, force: true });
    await run("ditto", [path.join(mount, "Overlay.app"), staged]);
    const { stdout } = await run("defaults", ["read", path.join(staged, "Contents", "Info.plist"), "CFBundleShortVersionString"]);
    if (stdout.trim() !== expectVersion) throw new Error(`The downloaded app says version ${stdout.trim()}, expected ${expectVersion}.`);
    fs.rmSync(old, { recursive: true, force: true });
    fs.renameSync(bundle, old);      // a running app can be moved; it keeps working until it restarts
    fs.renameSync(staged, bundle);   // the old copy is deleted on the next launch (removeOldBundle), not while it still runs
  } catch (e) {
    if (!fs.existsSync(bundle) && fs.existsSync(old)) fs.renameSync(old, bundle); // never leave you without an app
    fs.rmSync(staged, { recursive: true, force: true });
    throw e;
  } finally {
    await run("hdiutil", ["detach", mount, "-quiet"]).catch(() => {});
    fs.rmSync(mount, { recursive: true, force: true });
  }
}
