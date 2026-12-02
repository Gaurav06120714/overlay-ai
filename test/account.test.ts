import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { signInUrl, takeState } from "../electron/account";
import { startBridge } from "../electron/bridge";

const PORT = 17396; // not the real port, so a running Overlay doesn't interfere

function get(path: string, headers: Record<string, string> = {}): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const r = http.request({ host: "127.0.0.1", port: PORT, path, headers: { host: `127.0.0.1:${PORT}`, ...headers } }, res => {
      let d = ""; res.on("data", c => (d += c)); res.on("end", () => resolve({ status: res.statusCode!, body: d }));
    });
    r.on("error", reject); r.end();
  });
}

test("account: only the state this app made, once", () => {
  const state = new URL(signInUrl(17321)).searchParams.get("state")!;
  assert.match(state, /^[0-9a-f]{64}$/);
  assert.equal(new URL(signInUrl(PORT)).searchParams.get("port"), String(PORT), "a test port is passed to the page");
  const fresh = new URL(signInUrl(17321)).searchParams.get("state")!;
  assert.equal(takeState(state), false, "an older sign-in's state no longer works");
  assert.equal(takeState("0".repeat(64)), false, "a made-up state is refused");
  assert.equal(takeState(undefined), false);
  assert.equal(takeState(fresh), true);
  assert.equal(takeState(fresh), false, "a state works once");
});

test("bridge /auth: hands state + code to the app and shows a page, no pairing key needed", async () => {
  const seen: string[][] = [];
  const server = startBridge({
    key: () => "pairing-key", onProblem: () => {}, info: () => ({}), port: PORT,
    onAuth: async (state, code) => { seen.push([state, code]); return state === "good" ? "" : "This sign-in wasn't started from this Mac."; },
  });
  await new Promise(r => server.once("listening", r));
  try {
    const ok = await get("/auth?state=good&code=abc");
    assert.equal(ok.status, 200);
    assert.match(ok.body, /You're signed in/);
    const bad = await get("/auth?state=forged&code=abc");
    assert.equal(bad.status, 400);
    assert.match(bad.body, /wasn't started from this Mac/);
    assert.deepEqual(seen, [["good", "abc"], ["forged", "abc"]]);
    assert.equal((await get("/auth?state=good&code=abc", { host: "evil.example" })).status, 403, "DNS-rebinding host refused");
    assert.equal((await get("/auth?state=good&code=abc", { origin: "https://evil.example" })).status, 403, "a page's fetch is refused");
    assert.equal((await get("/ping")).status, 401, "everything else still needs the pairing key");
  } finally { server.close(); }
});
