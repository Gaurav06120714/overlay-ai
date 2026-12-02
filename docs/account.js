// "Sign in with Google" in the top bar, then an account menu. No server: Google Identity Services gives the page a
// signed ID token; we read the name, email and photo from it and keep them (and the setup checklist) in this
// browser's localStorage only. See /privacy.html.
(() => {
  const CLIENT_ID = "120705840049-prm4epgq66bkp8174hekqnhv4l8nr2fg.apps.googleusercontent.com";
  const KEY = "overlay.account";
  const DMG = "https://github.com/Gaurav06120714/overlay-ai/releases/latest/download/Overlay.dmg";
  const ZIP = "https://github.com/Gaurav06120714/overlay-ai/releases/latest/download/Overlay-Extension.zip";
  const STEPS = [
    ["install", "Install Overlay on your Mac", DMG],
    ["ai", "Choose your AI (Ollama is free and offline)", "/#start"],
    ["resume", "Add your resume in Overlay → Interview", "/#features"],
    ["extension", "Install the browser extension", "/#ext-install"],
    ["pair", "Pair it: paste the key from Overlay → General", "/#ext-install"],
    ["practice", "Do one practice interview", "/#practice"],
  ];

  const store = {
    get: k => { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode: works until reload */ } },
    del: k => { try { localStorage.removeItem(k); } catch {} },
  };
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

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
    .acct-err { color: #B8322A; font-size: 13px; max-width: 220px; }`;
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
          <a href="${ZIP}" role="menuitem">Download the browser extension</a>
          <a href="/#ext-install" role="menuitem">Pair the extension with the app</a>
          <a href="https://codevault-ig6c.onrender.com/login" role="menuitem">Open your coding hub</a>
          <a href="/app.html" role="menuitem">Practise interviews with AI</a>
          <a href="/#features" role="menuitem">All features</a>
        </div>
        <div class="acct-steps">
          <h4><span>Your setup</span><span>${count} of ${STEPS.length}</span></h4>
          ${STEPS.map(([id, text, href]) => `<label class="${done[id] ? "done" : ""}"><input type="checkbox" data-step="${id}" ${done[id] ? "checked" : ""}><span>${esc(text)}</span><a href="${href}">how</a></label>`).join("")}
        </div>
        <button class="acct-out">Sign out</button>
        <p class="acct-note">Saved in this browser only. <a href="/privacy.html">Privacy</a></p>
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
    slot.querySelector(".acct-out").onclick = () => {
      store.del(KEY);
      try { google.accounts.id.disableAutoSelect(); } catch {}
      render();
    };
  }

  function renderSignIn() {
    if (!window.google?.accounts?.id) return; // the Google script is still loading; render() runs again when it's ready
    google.accounts.id.initialize({
      client_id: CLIENT_ID,
      callback: r => {
        const p = claims(r.credential);
        if (!p) { slot.innerHTML = `<span class="acct-err">Sign-in didn't work. Please try again.</span>`; setTimeout(render, 4000); return; }
        store.set(KEY, { sub: p.sub, name: p.name || "", email: p.email || "", picture: p.picture || "" });
        render();
      },
      ux_mode: "popup",
      auto_select: false,
    });
    google.accounts.id.renderButton(slot, { type: "standard", theme: "outline", size: "large", shape: "pill", text: "signin_with", logo_alignment: "left" });
  }

  function start() {
    slot = document.getElementById("account");
    if (!slot || document.documentElement.classList.contains("phone")) return;
    slot.classList.add("acct");
    render();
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
