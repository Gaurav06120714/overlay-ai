import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { startBridge, cleanProblem, problemContext, type Problem } from "../electron/bridge";

const PORT = 17399; // not the real port, so a running Overlay doesn't interfere
const KEY = "test-key-123456789";

function req(opts: { method?: string; path: string; key?: string; origin?: string; host?: string; body?: string }): Promise<{ status: number; json: any }> {
  return new Promise((resolve, reject) => {
    const headers: Record<string, string> = { host: opts.host ?? `127.0.0.1:${PORT}` };
    if (opts.key !== undefined) headers["x-overlay-key"] = opts.key;
    if (opts.origin) headers.origin = opts.origin;
    if (opts.body) headers["content-type"] = "application/json";
    const r = http.request({ host: "127.0.0.1", port: PORT, method: opts.method ?? "GET", path: opts.path, headers }, res => {
      let d = ""; res.on("data", c => (d += c)); res.on("end", () => resolve({ status: res.statusCode!, json: d ? JSON.parse(d) : null }));
    });
    r.on("error", reject);
    if (opts.body) r.write(opts.body);
    r.end();
  });
}

test("browser bridge: only the extension with the right key gets through", async () => {
  const got: Problem[] = [];
  const server = startBridge({ key: () => KEY, onProblem: p => got.push(p), info: () => ({ version: "9.9.9" }), port: PORT });
  await new Promise(r => server.once("listening", r));
  try {
    const ext = "chrome-extension://abcdefghijklmnop";
    const problem = JSON.stringify({ source: "LeetCode", url: "https://leetcode.com/problems/two-sum/", title: "1. Two Sum", statement: "Return indices of two numbers that add up to target.", code: "class Solution {}" });

    assert.equal((await req({ path: "/ping", key: KEY, origin: ext })).json.version, "9.9.9", "extension + key: ping works");
    assert.equal((await req({ method: "POST", path: "/problem", key: KEY, origin: ext, body: problem })).status, 200);
    assert.equal(got.length, 1);
    assert.equal(got[0].title, "1. Two Sum");

    assert.equal((await req({ path: "/ping", key: "wrong", origin: ext })).status, 401, "wrong key");
    assert.equal((await req({ path: "/ping", origin: ext })).status, 401, "no key");
    assert.equal((await req({ method: "POST", path: "/problem", key: KEY, origin: "https://evil.example", body: problem })).status, 403, "a web page can't send, even with the key");
    assert.equal((await req({ path: "/ping", key: KEY, host: "evil.example:17399" })).status, 403, "DNS-rebinding host refused");
    assert.equal((await req({ method: "POST", path: "/problem", key: KEY, origin: ext, body: "{not json" })).status, 400);
    assert.equal((await req({ method: "POST", path: "/problem", key: KEY, origin: ext, body: JSON.stringify({ source: "x" }) })).status, 400, "empty problem refused");
    assert.equal((await req({ method: "POST", path: "/problem", key: KEY, origin: ext, body: JSON.stringify({ statement: "x".repeat(300_000) }) })).status, 413, "huge body refused");
    assert.equal((await req({ path: "/settings", key: KEY, origin: ext })).status, 404, "nothing else is exposed");
    assert.equal(got.length, 1, "none of the refused requests reached the app");
  } finally { server.close(); }
});

test("browser bridge: input is cleaned and capped, and becomes AI context", () => {
  const p = cleanProblem({ source: "CodeChef", url: "javascript:alert(1)", title: "T".repeat(1000), statement: "Add two numbers\u0000.", code: "x", language: "cpp" })!;
  assert.equal(p.url, "", "only http(s) links are kept");
  assert.equal(p.title.length, 300);
  assert.equal(p.statement, "Add two numbers.");
  assert.equal(cleanProblem({ title: 5, statement: [] }), null);
  const ctx = problemContext({ ...p, title: "Add Two Numbers" });
  assert.match(ctx, /open in the user's browser \(CodeChef\)/);
  assert.match(ctx, /# Add Two Numbers/);
  assert.match(ctx, /code so far \(cpp\)/);
});
