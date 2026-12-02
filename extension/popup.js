const $ = id => document.getElementById(id);
const ago = t => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? "just now" : m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`; };

async function refresh() {
  const s = await chrome.storage.local.get({ key: "", auto: true, last: null });
  $("auto").checked = s.auto;
  $("key").placeholder = s.key ? "saved · paste a new one to replace it" : "paste the key";
  const r = await chrome.runtime.sendMessage({ type: "ping" });
  $("state").className = "state " + (r?.ok ? "on" : "off");
  $("state").textContent = r?.ok ? `● Connected to Overlay ${r.version}${r.interview ? " · interview running" : ""}` : `● ${r?.error || "Not connected"}`;
  $("last").textContent = s.last ? `Last sent: ${s.last.source} · ${s.last.title} · ${ago(s.last.at)}${s.last.ok ? "" : ` (failed: ${s.last.error})`}` : "Nothing sent yet.";
}

$("save").onclick = async () => {
  const key = $("key").value.trim();
  if (!key) return;
  await chrome.storage.local.set({ key });
  $("key").value = "";
  $("saved").textContent = "Saved";
  refresh();
};
$("auto").onchange = () => chrome.storage.local.set({ auto: $("auto").checked });
$("sendNow").onclick = async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  try {
    const r = await chrome.tabs.sendMessage(tab.id, { type: "send-now" });
    $("sendNow").textContent = r?.ok ? "Sent" : "No problem found on this page";
  } catch {
    $("sendNow").textContent = "Not a supported site: select text, right-click";
  }
  setTimeout(refresh, 600);
};
refresh();
