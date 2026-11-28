import { test } from "node:test";
import assert from "node:assert/strict";
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { renderMarkdown } = require("../../renderer/markdown.js");

test("model output can't inject HTML", () => {
  const html = renderMarkdown('<img src=x onerror="alert(1)"> and <script>alert(1)</script>');
  assert.ok(!html.includes("<img"));
  assert.ok(!html.includes("<script"));
  assert.ok(html.includes("&lt;script&gt;"));
});

test("code fences become escaped <pre> blocks without the language tag", () => {
  const html = renderMarkdown("Use this:\n```python\nif a < b:\n    print('<ok>')\n```\nDone.");
  assert.match(html, /<pre><code>if a &lt; b:\n {4}print\('&lt;ok&gt;'\)\n<\/code><\/pre>/);
  assert.ok(!html.includes("python"));
});

test("_underscore italics_ render, snake_case words don't", () => {
  assert.ok(renderMarkdown("_Ollama · qwen2.5-coder:7b_").includes("<i>Ollama · qwen2.5-coder:7b</i>"));
  assert.ok(!renderMarkdown("use my_var_name here").includes("<i>"));
});

test("bullets, numbered lists, bold, inline code and headings", () => {
  const html = renderMarkdown("## Plan\n- **fast** path\n- uses `O(n)`\n1. one");
  assert.ok(html.includes("<h3>Plan</h3>"));
  assert.ok(html.includes("<li><b>fast</b> path</li>"));
  assert.ok(html.includes("<code>O(n)</code>"));
  assert.ok(html.includes("<li>one</li>"));
  assert.equal(html.match(/<ul>/g)?.length, 1); // consecutive items share one list
});
