// Tiny Markdown → HTML for answers. Escapes everything first, so model output can never inject HTML.
// ponytail: covers code fences, inline code, bold, headings and bullet lists; use a real parser (marked) for tables.
function renderMarkdown(src) {
  const esc = s => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const inline = s => esc(s)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
    .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, "$1<i>$2</i>")
    .replace(/(^|[\s(])_([^_\s][^_]*)_(?=$|[\s.,;:!?)])/g, "$1<i>$2</i>"); // _italic_, but not snake_case words
  const out = [];
  const parts = src.split(/```/);
  parts.forEach((part, i) => {
    if (i % 2 === 1) { // inside a code fence; drop the language tag line
      out.push(`<pre><code>${esc(part.replace(/^[^\n]*\n/, ""))}</code></pre>`);
      return;
    }
    let list = false;
    for (const line of part.split("\n")) {
      const item = line.match(/^\s*(?:[-*]|\d+\.)\s+(.*)/);
      if (item) { if (!list) { out.push("<ul>"); list = true; } out.push(`<li>${inline(item[1])}</li>`); continue; }
      if (list) { out.push("</ul>"); list = false; }
      const h = line.match(/^#{1,6}\s+(.*)/);
      if (h) out.push(`<h3>${inline(h[1])}</h3>`);
      else if (line.trim()) out.push(`<p>${inline(line)}</p>`);
    }
    if (list) out.push("</ul>");
  });
  return out.join("");
}

if (typeof module !== "undefined") module.exports = { renderMarkdown };
