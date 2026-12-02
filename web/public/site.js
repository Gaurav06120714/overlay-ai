// Shared by every overlayai.dev page. Each part runs only when its elements are on the page.
(() => {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const $ = id => document.getElementById(id);

  // Header gets a hairline once you scroll; the current page's nav link is marked.
  const site = document.querySelector(".site");
  if (site) {
    const onScroll = () => site.classList.toggle("scrolled", scrollY > 8);
    addEventListener("scroll", onScroll, { passive: true }); onScroll();
    const here = location.pathname.replace(/\.html$/, "").replace(/\/$/, "") || "/";
    site.querySelectorAll("nav a").forEach(a => { if (a.getAttribute("href") === here) a.setAttribute("aria-current", "page"); });
  }

  // Copy the install command.
  const copyBtn = $("copyCmd");
  if (copyBtn) copyBtn.addEventListener("click", async () => {
    try { await navigator.clipboard.writeText($("cmd").textContent); copyBtn.textContent = "Copied"; }
    catch { getSelection().selectAllChildren($("cmd")); copyBtn.textContent = "Press ⌘C"; }
    setTimeout(() => (copyBtn.textContent = "Copy"), 1800);
  });

  // AI chooser tabs (arrow keys move between tabs, as a tablist should).
  const tabs = [...document.querySelectorAll(".tab")];
  const pick = t => tabs.forEach(x => { const on = x === t; x.setAttribute("aria-selected", on); x.tabIndex = on ? 0 : -1; $(x.getAttribute("aria-controls")).hidden = !on; });
  tabs.forEach((t, i) => {
    t.addEventListener("click", () => pick(t));
    t.addEventListener("keydown", e => {
      const j = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : null;
      if (j === null) return;
      e.preventDefault(); const n = tabs[(j + tabs.length) % tabs.length]; pick(n); n.focus();
    });
  });

  // Split demo (home page): the same call twice, the left copy with the popup.
  if ($("callScene") && $("stage")) {
    const scene = $("callScene").content;
    const mine = $("mine"), theirs = $("theirs");
    theirs.append(scene.cloneNode(true));
    mine.append(scene.cloneNode(true), $("popScene").content.cloneNode(true));

    const split = $("split"), stage = $("stage"), range = $("pos");
    let touched = false;
    const setPos = v => { v = Math.max(4, Math.min(96, v)); split.style.setProperty("--pos", v + "%"); range.value = Math.round(v); };
    range.addEventListener("input", () => { touched = true; setPos(+range.value); });
    let dragging = false;
    const fromEvent = e => { const r = stage.getBoundingClientRect(); setPos(((e.clientX - r.left) / r.width) * 100); };
    range.addEventListener("pointerdown", e => { touched = true; dragging = true; range.setPointerCapture(e.pointerId); fromEvent(e); });
    range.addEventListener("pointermove", e => { if (dragging) fromEvent(e); });
    range.addEventListener("pointerup", () => (dragging = false));
    range.addEventListener("pointercancel", () => (dragging = false));

    // One orchestrated moment: the divider sweeps once when the demo first comes into view.
    const sweep = () => {
      if (reduce || touched) return;
      const keys = [[0, 50], [700, 74], [1500, 26], [2300, 50]], t0 = performance.now();
      const ease = t => 1 - Math.pow(1 - t, 4);
      const step = now => {
        if (touched) return;
        const t = Math.max(0, now - t0), i = keys.findIndex(k => k[0] > t);
        if (i === -1) return setPos(50);
        const [ta, va] = keys[i - 1], [tb, vb] = keys[i];
        setPos(va + (vb - va) * ease((t - ta) / (tb - ta)));
        requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    };

    // The popup: interviewer asks, auto-answer streams.
    const DEMO = [
      { q: "How would you design a rate limiter for an API?", a: ["Token bucket per user, stored in Redis", "Atomic <code>INCR</code> with a TTL for each window", "Return <code>429</code> with a <code>Retry-After</code> header", "Key by user so it works across many servers"] },
      { q: "What's the difference between a process and a thread?", a: ["A process has its own memory space", "Threads share memory inside one process", "Threads are cheaper to create and switch", "Shared memory needs locks to stay safe"] },
      { q: "Tell me about a project you're proud of.", a: ["Built an exam-proctoring app with OpenCV and FastAPI", "Detected faces and tab switches in real time", "Hard part: false alarms in low light", "Fixed it with adaptive thresholds"] },
    ];
    const heard = mine.querySelector("[data-heard]"), ans = mine.querySelector("[data-ans]"), talk = mine.querySelector(".tile.talk"), timer = mine.querySelector("[data-timer]");
    const theirTalk = theirs.querySelector(".tile.talk");
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    let visible = false;
    const whenVisible = async () => { while (!visible) await sleep(300); };
    const render = (d, n) => { ans.innerHTML = `<ul>${d.a.map((x, i) => `<li class="${i < n ? "in" : ""}">${x}</li>`).join("")}</ul>`; };

    (async function run() {
      if (reduce) { heard.textContent = "Them: " + DEMO[0].q; render(DEMO[0], 4); return; }
      for (let i = 0; ; i = (i + 1) % DEMO.length) {
        const d = DEMO[i];
        await whenVisible();
        ans.innerHTML = ""; heard.textContent = "Them: "; talk.classList.add("talk"); theirTalk.classList.add("talk");
        for (const ch of d.q) { heard.textContent += ch; await sleep(26); }
        talk.classList.remove("talk"); theirTalk.classList.remove("talk");
        ans.innerHTML = `<span class="wait">Answering<span class="caret"></span></span>`;
        await sleep(700);
        render(d, 0);
        for (const li of ans.querySelectorAll("li")) { await sleep(300); li.classList.add("in"); }
        await sleep(3800);
      }
    })();

    let secs = 12 * 60 + 4, swept = false;
    setInterval(() => { if (!visible || reduce) return; secs++; timer.textContent = `● ${String(Math.floor(secs / 60)).padStart(2, "0")}:${String(secs % 60).padStart(2, "0")}`; }, 1000);
    // Pause the demo while it's off screen.
    new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      if (visible && !swept) { swept = true; setTimeout(sweep, 500); }
    }, { threshold: 0.35 }).observe(stage);
  }

  // What's new: rendered from CHANGELOG.md on GitHub, so every release shows up here by itself.
  // Links like /whats-new#v1.5.1 (the app's "What's new" button) open that version, highlighted.
  const list = $("wnList"), more = $("wnMore");
  if (list) (async () => {
    const esc = s => s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
    const inline = s => esc(s)
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
      .replace(/(^|[\s(])[*_]([^*_]+)[*_](?=[\s).,:;]|$)/g, "$1<i>$2</i>")
      .replace(/\[([^\]]+)\]\((https:\/\/[^)\s]+)\)/g, '<a href="$2">$1</a>');
    let md;
    try {
      const r = await fetch("https://raw.githubusercontent.com/Gaurav06120714/overlay-ai/main/CHANGELOG.md", { cache: "no-cache" });
      if (!r.ok) throw 0;
      md = await r.text();
    } catch {
      list.innerHTML = '<p class="note">Couldn\'t load the list of changes. See <a href="https://github.com/Gaurav06120714/overlay-ai/releases">all releases on GitHub</a>.</p>';
      return;
    }
    const sections = []; let cur, items, para;
    for (const line of md.split("\n")) {
      const h = line.match(/^## (.+?)(?: \(([^)]+)\))?\s*$/);
      if (h) {
        const v = /^\d+\.\d+\.\d+$/.test(h[1]) ? h[1] : null;
        cur = { title: h[1], date: h[2] ?? "", id: v ? "v" + v : h[1].toLowerCase().replace(/[^a-z0-9]+/g, "-"), version: v, html: [] };
        sections.push(cur); items = para = null; continue;
      }
      if (!cur) continue;
      if (!line.trim()) { items = para = null; continue; }
      const li = line.match(/^- (.*)/);
      if (li) { if (!items) { items = []; cur.html.push(items); } items.push(li[1]); para = null; continue; }
      if (/^\s+\S/.test(line) && items) { items[items.length - 1] += " " + line.trim(); continue; }
      if (para) { para.text += " " + line.trim(); continue; }
      para = { text: line.trim() }; cur.html.push(para); items = null;
    }
    const want = decodeURIComponent(location.hash.slice(1));
    const latest = sections.find(s => s.version);
    const SHOW = 4;
    list.innerHTML = sections.map((s, i) => {
      const body = s.html.map(b => Array.isArray(b) ? `<ul>${b.map(x => `<li>${inline(x)}</li>`).join("")}</ul>` : `<p>${inline(b.text)}</p>`).join("");
      const tags = (s === latest ? '<span class="badge">Latest</span>' : "") + (s.id === want && s.version ? '<span class="badge">Your update</span>' : "");
      return `<article class="wn${s.id === want ? " this" : ""}" id="${esc(s.id)}" ${i >= SHOW && s.id !== want ? "hidden" : ""}><h3>${s.version ? "Version " + esc(s.version) : esc(s.title)} <span class="date">${esc(s.date)}</span>${tags}</h3>${body}</article>`;
    }).join("");
    const hiddenCount = list.querySelectorAll(".wn[hidden]").length;
    if (hiddenCount && more) {
      more.hidden = false;
      more.textContent = `Show all ${sections.length} versions`;
      more.onclick = () => { list.querySelectorAll(".wn[hidden]").forEach(a => (a.hidden = false)); more.hidden = true; };
    }
    if (want && $(want)) $(want).scrollIntoView({ block: "start" });
  })();
})();
