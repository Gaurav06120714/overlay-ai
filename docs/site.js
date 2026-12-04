// Shared by every overlayai.dev page. Each part runs only when its elements are on the page.
(() => {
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
})();
