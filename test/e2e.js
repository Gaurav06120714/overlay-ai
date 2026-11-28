// End-to-end check of the real app: `npm run e2e` (needs Ollama running with a model).
// Runs Overlay with a throwaway settings + sessions folder, listening off (the mic is never opened),
// then drives both windows from the inside: start interview → answer → minimize → end → session file → recap.
const { app, BrowserWindow } = require("electron");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

// Keep painting windows that are covered or on another desktop, so screenshots aren't stale frames.
app.commandLine.appendSwitch("disable-backgrounding-occluded-windows");
app.commandLine.appendSwitch("disable-renderer-backgrounding");

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "overlay-e2e-"));
app.setPath("userData", path.join(tmp, "data"));
app.setPath("documents", path.join(tmp, "docs"));
fs.mkdirSync(path.join(tmp, "data"), { recursive: true });
fs.writeFileSync(path.join(tmp, "data", "settings.json"), JSON.stringify({
  version: 2, stt: "off", provider: "ollama", hiddenFromCapture: true, showTray: false,
  name: "Test User", role: "Backend Engineer", company: "E2E Corp", mode: "general",
}));

const results = [];
const check = (name, ok, detail = "") => { results.push(ok); console.log(`${ok ? "✔" : "✖"} ${name}${detail ? ` — ${detail}` : ""}`); };
const wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 20000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = await fn(); if (v) return v; await wait(200); } return null; };
const windows = () => BrowserWindow.getAllWindows().filter(w => !w.isDestroyed());
const homeWin = () => windows().find(w => w.webContents.getURL().endsWith("home.html"));
const popup = () => windows().find(w => w.webContents.getURL().endsWith("overlay.html"));
const js = (w, code) => w.webContents.executeJavaScript(code);
// E2E_SHOTS=dir saves screenshots of each screen (page captures work even with screen-share protection on).
const shot = async (w, name) => {
  if (!process.env.E2E_SHOTS) return;
  fs.mkdirSync(process.env.E2E_SHOTS, { recursive: true });
  await wait(500);
  fs.writeFileSync(path.join(process.env.E2E_SHOTS, `${name}.png`), (await w.webContents.capturePage()).toPNG());
};

require(path.join(__dirname, "../dist/electron/main.js"));

app.whenReady().then(async () => {
  try {
    const home = await until(() => { const h = homeWin(); return h && !h.webContents.isLoading() && h.isVisible() && h; });
    check("main window opens", !!home);
    check("no popup before the interview", !popup());
    const checks = await until(() => js(home, `document.querySelectorAll("#checks .check").length`));
    check("readiness list renders", checks >= 6, `${checks} checks`);
    check("profile fields load from settings", (await js(home, `$("company").value`)) === "E2E Corp");
    await shot(home, "1-main-window");
    for (const p of ["models", "listening", "shortcuts"]) { await js(home, `go("${p}")`); await wait(1500); await shot(home, `2-${p}`); }
    await js(home, `go("interview")`);

    await js(home, `$("startBtn").click()`);
    const pop = await until(() => { const p = popup(); return p && !p.webContents.isLoading() && p.isVisible() && p; });
    check("Start interview opens the popup", !!pop);
    check("main window hides during the interview", !homeWin().isVisible());

    await until(() => js(pop, `!!S`));
    check("popup shows the timer", /● \d\d:\d\d/.test(await js(pop, `$("timer").textContent`)));
    check("mic is not opened when listening is off", (await js(pop, `live.mic === null && live.contexts.length === 0`)) === true);

    await js(pop, `addLine("them", "What is a hash map? Answer in one short sentence."); ask()`);
    const answer = await until(() => js(pop, `answers[0] && answers[0].by ? answers[0].md : ""`), 60000);
    check("answer streams from the AI", !!answer && answer.length > 10, (answer || "").slice(0, 60).replace(/\n/g, " "));
    check("answer shows model and speed", /first word/.test(await js(pop, `$("by").textContent`)));
    await shot(pop, "3-interview-popup");

    await js(pop, `$("collapseBtn").click()`);
    await wait(400);
    check("minimize shrinks the popup", pop.getBounds().height === 62, `height ${pop.getBounds().height}`);
    await shot(pop, "4-popup-minimized");
    await js(pop, `$("collapseBtn").click()`);
    await wait(400);
    check("expand restores it", pop.getBounds().height === 500);

    await js(pop, `$("endBtn").click()`);
    await wait(300);
    check("first ✕ click only asks to confirm", !!popup() && (await js(pop, `$("endBtn").textContent`)) === "end?");
    await js(pop, `$("endBtn").click()`);
    const ended = await until(() => !popup() && homeWin()?.isVisible());
    check("second click ends: popup closes, main window returns", !!ended);

    const dir = path.join(tmp, "docs", "Overlay Sessions");
    const files = fs.existsSync(dir) ? fs.readdirSync(dir) : [];
    check("session saved to Overlay Sessions", files.length === 1 && files[0].includes("E2E Corp"), files[0]);
    const md = files[0] ? fs.readFileSync(path.join(dir, files[0]), "utf8") : "";
    check("session has transcript and answer", md.includes("What is a hash map") && md.includes("## Answers"));
    const onSessions = await until(() => js(homeWin(), `page === "sessions" && current`));
    check("main window opens the finished session", onSessions === files[0]);

    await js(homeWin(), `$("recapBtn").click()`);
    const recap = await until(() => js(homeWin(), `!$("recapBtn").disabled && $("recapState").textContent`), 90000);
    check("AI recap is written into the session", !!recap && recap.startsWith("✓") && fs.readFileSync(path.join(dir, files[0]), "utf8").includes("## Recap"), recap || "timed out");
    await shot(homeWin(), "5-session-recap");
  } catch (e) {
    check("no errors", false, e.stack);
  }
  const failed = results.filter(r => !r).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  fs.rmSync(tmp, { recursive: true, force: true });
  app.exit(failed ? 1 : 0);
});
