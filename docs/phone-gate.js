// Overlay is a Mac app: on phones and tablets, show one page that says so (with the link to copy or share)
// instead of the full site. Runs in <head> so the full page never flashes first.
(() => {
  const ua = navigator.userAgent;
  const handheld = /Android|iPhone|iPad|iPod|Mobile|Silk|Kindle|Opera Mini|IEMobile/i.test(ua)
    || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)               // iPadOS asks for the desktop site
    || matchMedia("(max-width: 640px) and (pointer: coarse)").matches;      // any other small touch screen
  if (!handheld) return;
  document.documentElement.classList.add("phone");

  const style = document.createElement("style");
  style.textContent = `
    html.phone body > *:not(#phone-gate) { display: none !important; }
    html.phone body { margin: 0; background: #F5F6F8; }
    #phone-gate { min-height: 100svh; box-sizing: border-box; display: flex; flex-direction: column; justify-content: center; padding: 32px 24px calc(32px + env(safe-area-inset-bottom));
      font: 17px/1.55 "Instrument Sans", -apple-system, system-ui, sans-serif; color: #12151C; }
    #phone-gate .logo { display: flex; align-items: center; gap: 10px; font: 700 22px "Bricolage Grotesque", -apple-system, system-ui, sans-serif; margin-bottom: 36px; }
    #phone-gate .logo svg { width: 34px; height: 34px; }
    #phone-gate h1 { font: 800 34px/1.08 "Bricolage Grotesque", -apple-system, system-ui, sans-serif; letter-spacing: -.02em; margin: 0 0 14px; }
    #phone-gate p { margin: 0 0 12px; color: #353B49; }
    #phone-gate .url { margin: 22px 0 18px; padding: 12px 14px; border: 1px solid #C8CDD7; border-radius: 10px; background: #fff; font: 500 16px "JetBrains Mono", ui-monospace, Menlo, monospace; }
    #phone-gate .row { display: flex; gap: 10px; flex-wrap: wrap; }
    #phone-gate button { min-height: 48px; padding: 0 20px; border-radius: 10px; font-family: inherit; font-size: 16px; font-weight: 600; border: 1px solid #C8CDD7; background: #fff; color: #12151C; }
    #phone-gate button.go { background: #2B45D4; border-color: #2B45D4; color: #fff; }
    #phone-gate a.web { display: inline-flex; align-items: center; min-height: 48px; padding: 0 20px; border-radius: 10px; border: 1px solid #C8CDD7; background: #fff; color: #2B45D4; font-weight: 600; text-decoration: none; }
    #phone-gate small { display: block; margin-top: 28px; color: #5B6170; font-size: 14px; }`;
  document.head.appendChild(style);

  document.addEventListener("DOMContentLoaded", () => {
    const link = "https://overlayai.dev";
    const gate = document.createElement("main");
    gate.id = "phone-gate";
    gate.innerHTML = `
      <div class="logo"><svg viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="15" fill="#12151C"/><circle cx="32" cy="32" r="16" fill="none" stroke="#F5F6F8" stroke-width="3.5"/><path d="M32 16a16 16 0 0 0 0 32z" fill="#F5F6F8"/></svg>Overlay</div>
      <h1>Overlay is a Mac app.</h1>
      <p>The interview copilot runs on your computer, next to your interview or call.</p>
      <p>Open this link on your Mac to download it:</p>
      <div class="url">overlayai.dev</div>
      <div class="row"><button class="go" id="pg-copy">Copy link</button>${navigator.share ? '<button id="pg-share">Send to my Mac</button>' : ""}</div>
      <p style="margin-top:26px">On your phone you can still practise interviews and coding in the browser:</p>
      <div class="row"><a class="web" href="/app">Use Overlay on the web</a><a class="web" href="/login">Sign in</a></div>
      <small>Mac app: free · macOS 13 or later · Apple silicon</small>`;
    document.body.prepend(gate);
    const copy = gate.querySelector("#pg-copy");
    copy.onclick = async () => {
      try { await navigator.clipboard.writeText(link); copy.textContent = "Copied"; } catch { copy.textContent = "overlayai.dev"; }
    };
    gate.querySelector("#pg-share")?.addEventListener("click", () => navigator.share({ title: "Overlay for Mac", url: link }).catch(() => {}));
  });
})();
