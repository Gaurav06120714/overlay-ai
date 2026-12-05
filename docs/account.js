// "Sign in with Google" in the top bar, then an account menu. Google Identity Services gives the page a signed
// ID token; the Overlay server (/api, same origin) checks it and starts the session every page of the site uses,
// so signing in here signs you in to the coding hub too. Where there is no server (a static copy of the site),
// it falls back to keeping the name, email and photo in this browser only. See /privacy.html.
(() => {
  const CLIENT_ID = "120705840049-prm4epgq66bkp8174hekqnhv4l8nr2fg.apps.googleusercontent.com";
  const KEY = "overlay.account";
  const DMG = "https://github.com/Gaurav06120714/overlay-ai/releases/latest/download/Overlay.dmg";
  const STEPS = [
    ["install", "Install Overlay on your Mac", DMG],
    ["ai", "Choose your AI (Ollama is free and offline)", "/download"],
    ["resume", "Add your resume in Overlay → Interview", "/features"],
    ["jd", "Paste a job description and start a mock interview", "/features#use"],
    ["practice", "Do one practice round", "/features#practice"],
  ];

  const store = {
    get: k => { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode: works until reload */ } },
    del: k => { try { localStorage.removeItem(k); } catch {} },
  };
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

  // The site's account server. Answers JSON when present; a static host answers 404 HTML, which means "no server".
  const api = (path, body) => fetch(`/api/auth/${path}`, {
    method: body === undefined ? "GET" : "POST",
    credentials: "include",
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = r => (r.headers.get("content-type") || "").includes("application/json");

  /** The signed-in server user, null when signed out, undefined when there is no server. */
  async function serverUser() {
    // Signed-out visitors (no "signed in" hint cookie and no remembered account) skip the call, which would
    // answer 401 and log an error in their console. A remembered account still checks, in case it ended.
    if (!/(?:^|; )cv_in=/.test(document.cookie) && !store.get(KEY)) return null;
    try {
      let r = await api("me");
      if (r.status === 401 && json(r)) { await api("refresh", {}); r = await api("me"); }
      if (!json(r)) return undefined;
      if (!r.ok) return null;
      const u = (await r.json()).user;
      return u ? { id: u.id, name: u.displayName || u.handle || "", email: u.email || "", picture: u.avatarUrl || "", handle: u.handle } : null;
    } catch { return undefined; }
  }

  /** Matches this browser's account to the server session (sign-in on /login, sign-out elsewhere, expiry). */
  async function sync() {
    const u = await serverUser();
    if (u === undefined) return; // no server: keep the browser-only account
    const local = store.get(KEY);
    // Signed out on the server: drop any browser-only sign-in too (from before the site had a server), so the
    // Google button shows and one sign-in covers every page, instead of a name here and a login wall in the hub.
    if (!u) { if (local) { store.del(KEY); render(); } return; }
    const sub = local && local.email === u.email ? local.sub : `srv:${u.id}`;
    store.set(KEY, { sub, name: u.name, email: u.email, picture: u.picture || local?.picture || "", handle: u.handle, server: true });
    render();
  }

  const css = document.createElement("style");
  css.textContent = `
    .acct { position: relative; display: inline-flex; align-items: center; min-height: 44px; }
    .acct-btn { display: inline-flex; align-items: center; gap: 8px; min-height: 40px; padding: 3px 12px 3px 4px; border-radius: 99px; border: 1px solid #C8CDD7; background: #fff; color: #12151C; font: 600 15px "Instrument Sans", system-ui, sans-serif; cursor: pointer; }
    .acct-btn:hover { border-color: #AEB4C0; }
    .acct-btn img, .acct-av { width: 32px; height: 32px; border-radius: 50%; object-fit: cover; background: #E8EBFB; }
    .acct-av { display: grid; place-items: center; color: #1D2F9C; font-weight: 700; }
    .acct-menu { position: absolute; right: 0; top: calc(100% + 8px); width: 340px; max-width: calc(100vw - 32px); background: #FCFCFD; border: 1px solid #E0E3E9; border-radius: 14px; box-shadow: 0 12px 32px -12px rgba(18,21,28,.25); padding: 14px; z-index: 50; text-align: left; font: 400 15px/1.45 "Instrument Sans", system-ui, sans-serif; color: #12151C; }
    .acct-menu[hidden] { display: none; }
    .acct-who { display: flex; gap: 10px; align-items: center; padding-bottom: 12px; border-bottom: 1px solid #E0E3E9; }
    .acct-who b { display: block; } .acct-who span { color: #5B6170; font-size: 13.5px; word-break: break-all; }
    .acct-links { display: grid; gap: 2px; padding: 10px 0; border-bottom: 1px solid #E0E3E9; }
    .acct-links a { color: #12151C; text-decoration: none; padding: 7px 8px; border-radius: 8px; }
    .acct-links a:hover { background: #E8EBFB; color: #1D2F9C; }
    .acct-steps { padding: 10px 0; border-bottom: 1px solid #E0E3E9; }
    .acct-steps h4 { margin: 0 0 6px; font-size: 13.5px; color: #5B6170; font-weight: 600; display: flex; justify-content: space-between; }
    .acct-steps label { display: flex; gap: 8px; align-items: flex-start; padding: 5px 4px; cursor: pointer; font-size: 14.5px; }
    .acct-steps input { accent-color: #2B45D4; margin-top: 3px; }
    .acct-steps label.done span { color: #5B6170; text-decoration: line-through; }
    .acct-steps a { font-size: 13px; margin-left: auto; white-space: nowrap; }
    .acct-out { margin-top: 10px; width: 100%; min-height: 40px; border-radius: 10px; border: 1px solid #C8CDD7; background: #fff; font: 600 14.5px "Instrument Sans", system-ui, sans-serif; cursor: pointer; color: #12151C; }
    .acct-out:hover { border-color: #AEB4C0; }
    .acct-note { color: #5B6170; font-size: 12.5px; margin: 8px 2px 0; }
    .acct-err { color: #B8322A; font-size: 13px; max-width: 220px; }
    #ovl-update { position: fixed; left: 50%; bottom: 20px; transform: translateX(-50%); z-index: 100; display: flex; align-items: center; gap: 14px; width: max-content; max-width: calc(100vw - 32px); padding: 10px 10px 10px 18px; border-radius: 99px; background: #12151C; color: #fff; font: 500 14.5px "Instrument Sans", system-ui, sans-serif; box-shadow: 0 12px 32px -12px rgba(18,21,28,.45); }
    #ovl-update button { flex: none; border: 0; border-radius: 99px; padding: 8px 16px; background: #fff; color: #12151C; font: 600 14px "Instrument Sans", system-ui, sans-serif; cursor: pointer; }`;
  document.head.appendChild(css);

  /** The ID token's claims, checked for this site's client and Google as issuer. */
  function claims(jwt) {
    try {
      const p = JSON.parse(decodeURIComponent(escape(atob(jwt.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")))));
      const okIss = p.iss === "accounts.google.com" || p.iss === "https://accounts.google.com";
      return p.aud === CLIENT_ID && okIss && p.exp * 1000 > Date.now() && p.sub ? p : null;
    } catch { return null; }
  }

  let slot;
  function render() {
    const user = store.get(KEY);
    dispatchEvent(new Event("overlay:account")); // pages that show sign-in state (Practise) redraw it
    slot.innerHTML = "";
    if (!user) return renderSignIn();
    const first = (user.name || user.email || "You").split(" ")[0];
    const done = store.get(`${KEY}.steps.${user.sub}`) || {};
    const count = STEPS.filter(s => done[s[0]]).length;
    slot.innerHTML = `
      <button class="acct-btn" aria-haspopup="true" aria-expanded="false">${user.picture ? `<img src="${esc(user.picture)}" alt="" referrerpolicy="no-referrer">` : `<span class="acct-av">${esc(first[0])}</span>`}${esc(first)}</button>
      <div class="acct-menu" role="menu" hidden>
        <div class="acct-who">${user.picture ? `<img class="acct-av" src="${esc(user.picture)}" alt="" referrerpolicy="no-referrer">` : `<span class="acct-av">${esc(first[0])}</span>`}<div><b>${esc(user.name || first)}</b><span>${esc(user.email || "")}</span></div></div>
        <div class="acct-links">
          <a href="${DMG}" role="menuitem">Download Overlay for Mac</a>
          <a href="/dashboard" role="menuitem">Open your coding hub</a>
          ${user.handle ? `<a href="/u/${encodeURIComponent(user.handle)}" role="menuitem">Your public profile</a>` : ""}
          <a href="/app" role="menuitem">Practise interviews with AI</a>
          <a href="/features" role="menuitem">All features</a>
        </div>
        <div class="acct-steps">
          <h4><span>Your setup</span><span>${count} of ${STEPS.length}</span></h4>
          ${STEPS.map(([id, text, href]) => `<label class="${done[id] ? "done" : ""}"><input type="checkbox" data-step="${id}" ${done[id] ? "checked" : ""}><span>${esc(text)}</span><a href="${href}">how</a></label>`).join("")}
        </div>
        <button class="acct-out">Sign out</button>
        <p class="acct-note">${user.server ? "Signed in across overlayai.dev." : "Saved in this browser only."} <a href="/privacy">Privacy</a></p>
      </div>`;
    const btn = slot.querySelector(".acct-btn"), menu = slot.querySelector(".acct-menu");
    const open = on => { menu.hidden = !on; btn.setAttribute("aria-expanded", String(on)); };
    btn.onclick = e => { e.stopPropagation(); open(menu.hidden); };
    menu.onclick = e => e.stopPropagation();
    document.addEventListener("click", () => open(false));
    document.addEventListener("keydown", e => { if (e.key === "Escape") { open(false); btn.focus(); } });
    menu.querySelectorAll("input[data-step]").forEach(cb => cb.onchange = () => {
      const d = store.get(`${KEY}.steps.${user.sub}`) || {};
      d[cb.dataset.step] = cb.checked;
      store.set(`${KEY}.steps.${user.sub}`, d);
      render(); slot.querySelector(".acct-menu").hidden = false; slot.querySelector(".acct-btn").setAttribute("aria-expanded", "true");
    });
    slot.querySelector(".acct-out").onclick = async () => {
      if (user.server) { try { await api("logout", {}); } catch {} }
      store.del(KEY);
      try { google.accounts.id.disableAutoSelect(); } catch {}
      render();
    };
  }

  function renderSignIn() {
    if (!window.google?.accounts?.id) return; // the Google script is still loading; render() runs again when it's ready
    google.accounts.id.initialize({
      client_id: CLIENT_ID,
      callback: async r => {
        const p = claims(r.credential);
        if (!p) { slot.innerHTML = `<span class="acct-err">Sign-in didn't work. Please try again.</span>`; setTimeout(render, 4000); return; }
        store.set(KEY, { sub: p.sub, name: p.name || "", email: p.email || "", picture: p.picture || "" });
        render();
        // Start the site-wide session; the server re-checks the token with Google.
        try { const s = await api("google", { credential: r.credential }); if (json(s) && s.ok) await sync(); } catch {}
      },
      ux_mode: "popup",
      auto_select: false,
    });
    google.accounts.id.renderButton(slot, { type: "standard", theme: "outline", size: "large", shape: "pill", text: "signin_with", logo_alignment: "left" });
    // In-page sign-in spots (the Practise page's "Sign in to start" card) get the same button.
    document.querySelectorAll("[data-signin]").forEach(el => google.accounts.id.renderButton(el, { type: "standard", theme: "filled_blue", size: "large", shape: "pill", text: "signin_with", logo_alignment: "left" }));
  }

  // A new deploy while this tab was open (the build writes /version.txt): offer a refresh rather than keep showing
  // pages that may have changed or gone. Checks every 5 minutes and whenever the tab comes back into view.
  function watchVersion() {
    let seen;
    const check = async () => {
      try {
        const v = (await (await fetch(`/version.txt?t=${Date.now()}`, { cache: "no-store" })).text()).trim();
        if (!/^\d+$/.test(v)) return; // a static copy without the file
        if (!seen) seen = v;
        else if (v !== seen && !document.getElementById("ovl-update")) {
          const b = document.createElement("div");
          b.id = "ovl-update"; b.setAttribute("role", "status");
          b.innerHTML = `<span>Overlay has been updated.</span><button type="button">Refresh</button>`;
          b.querySelector("button").onclick = () => location.reload();
          document.body.appendChild(b);
        }
      } catch {}
    };
    check();
    setInterval(check, 5 * 60_000);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) check(); });
  }

  function start() {
    watchVersion();
    slot = document.getElementById("account");
    if (!slot || document.documentElement.classList.contains("phone")) return;
    slot.classList.add("acct");
    render();
    sync();
    // A signed-in person clicked Download: the server sends a thank-you mail with the setup steps (once).
    document.addEventListener("click", e => {
      const a = e.target.closest && e.target.closest('a[href*="Overlay.dmg"]');
      if (a && store.get(KEY)?.server) fetch("/api/auth/mail/download", { method: "POST", credentials: "include", keepalive: true }).catch(() => {});
    });
    // Loaded even when signed in, so "Sign out" can show the button straight away.
    const s = document.createElement("script");
    s.src = "https://accounts.google.com/gsi/client";
    s.async = true;
    s.onload = () => { if (!store.get(KEY)) render(); };
    s.onerror = () => { if (!store.get(KEY)) slot.innerHTML = ""; }; // blocked or offline: no button rather than a broken one
    document.head.appendChild(s);
  }
  document.readyState === "loading" ? document.addEventListener("DOMContentLoaded", start) : start();
})();
