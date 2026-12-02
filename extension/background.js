// Sends problems to the Overlay app on this Mac (127.0.0.1 only) with the pairing key from the popup.
const BRIDGE = "http://127.0.0.1:17321";

async function settings() {
  const s = await chrome.storage.local.get({ key: "", auto: true });
  return s;
}

async function bridge(path, body) {
  const { key } = await settings();
  if (!key) return { ok: false, error: "Paste the pairing key from Overlay → General." };
  try {
    const r = await fetch(BRIDGE + path, {
      method: body ? "POST" : "GET",
      headers: { "x-overlay-key": key, ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const j = await r.json().catch(() => ({}));
    if (r.status === 401) return { ok: false, error: "Wrong key. Copy it again from Overlay → General." };
    return r.ok ? { ok: true, ...j } : { ok: false, error: j.error || `HTTP ${r.status}` };
  } catch {
    return { ok: false, error: "Overlay isn't running." };
  }
}

async function sendProblem(problem) {
  const r = await bridge("/problem", problem);
  await chrome.storage.local.set({ last: { ok: r.ok, error: r.error || "", title: problem.title || problem.statement.slice(0, 60), source: problem.source, at: Date.now() } });
  chrome.action.setBadgeText({ text: r.ok ? "✓" : "!" });
  chrome.action.setBadgeBackgroundColor({ color: r.ok ? "#1F8A55" : "#D9473D" });
  return r;
}

chrome.runtime.onMessage.addListener((m, _sender, reply) => {
  if (m?.type === "problem") {
    settings().then(s => (s.auto ? sendProblem(m.problem) : null)).then(reply);
    return true;
  }
  if (m?.type === "ping") { bridge("/ping").then(reply); return true; }
});

// Any website: select text, right-click, "Send to Overlay".
chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({ id: "send-selection", title: "Send to Overlay", contexts: ["selection"] });
});
chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId !== "send-selection" || !info.selectionText) return;
  let host = "";
  try { host = new URL(tab?.url || "").hostname.replace(/^www\./, ""); } catch {}
  sendProblem({ source: host || "Browser", url: tab?.url || "", title: "Selected text", statement: info.selectionText, code: "", language: "" });
});
