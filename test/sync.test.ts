import test from "node:test";
import assert from "node:assert/strict";
import { interviewItem, practiceItem, pending, push, type SyncItem } from "../electron/sync";

test("interview file → date, company, answered questions and recap, never the transcript", () => {
  const md = "# Interview\n\n## Transcript\n\n- **Them:** secret words\n\n## Answers\n\n### 1. a\nx\n\n### 2. b\ny\n\n## Recap\n_Ollama_\n\nWent well.\n";
  const it = interviewItem("2026-12-02 12-18 Acme.md", md, 0)!;
  assert.equal(it.kind, "interview");
  assert.equal(it.title, "Interview · Acme");
  assert.equal(it.questions, 2);
  assert.equal(it.recap, "Went well.");
  assert.equal(new Date(it.startedAt).getHours(), 12);
  assert.ok(!JSON.stringify(it).includes("secret"));
  assert.equal(interviewItem("2026-12-02 12-18 Interview.md", md, 0)!.title, "Interview");
  assert.equal(it.durationSec, null); // mtime 0: before the start, so unknown
  assert.equal(interviewItem("2026-12-02 12-18 Acme.md", md, it.startedAt + 34 * 60_000)!.durationSec, 34 * 60);
});

test("practice session files and empty sessions are skipped", () => {
  assert.equal(interviewItem("2026-12-02 12-18 Practice Acme.md", "### 1. q", 0), null);
  assert.equal(interviewItem("2026-12-02 12-18.md", "# nothing\n## Transcript\n", 0), null);
});

test("practice run → average of scored rounds and total time", () => {
  const it = practiceItem({ id: "r1", started: 1000, mode: "coding", rounds: [{ question: "q1", score: 7, seconds: 60 }, { question: "q2", score: null, seconds: 30 }, { question: "q3", score: 8, seconds: 10 }] })!;
  assert.deepEqual([it.clientId, it.title, it.questions, it.avgScore, it.durationSec], ["p:r1", "Coding practice", 3, 7.5, 100]);
  assert.equal(practiceItem({ id: "r2", started: 1, mode: "general", rounds: [] }), null);
});

test("push sends the target role with items, alone when only the role changed, and not again once sent", async () => {
  const a: SyncItem = { clientId: "p:1", kind: "practice", title: "t", startedAt: 1, questions: 1 };
  const bodies: any[] = [];
  const ok = (async (_u: string, init: any) => { bodies.push(JSON.parse(init.body)); return { ok: true, status: 200 }; }) as unknown as typeof fetch;
  let r = await push("https://x", "tok", "me", [a], { account: "", sent: {} }, ok, "  Product Manager ");
  assert.deepEqual([bodies[0].items.length, bodies[0].role, r.state.role], [1, "Product Manager", "Product Manager"]);
  r = await push("https://x", "tok", "me", [a], r.state, ok, "Product Manager");
  assert.equal(bodies.length, 1); // nothing new, same role: no request
  r = await push("https://x", "tok", "me", [a], r.state, ok, "");
  assert.deepEqual([bodies.length, bodies[1].items.length, bodies[1].role, r.state.role], [2, 0, "", ""]); // cleared role goes alone
  const fail = (async () => ({ ok: false, status: 500 })) as unknown as typeof fetch;
  const f = await push("https://x", "tok", "me", [a], r.state, fail, "SDE");
  assert.equal(f.state.role, ""); // not sent, so retried next time
});

test("push sends only new or changed items, per account, and keeps going on the next call after a failure", async () => {
  const a: SyncItem = { clientId: "p:1", kind: "practice", title: "t", startedAt: 1, questions: 1 };
  const b: SyncItem = { ...a, clientId: "p:2" };
  const bodies: any[] = [];
  const ok = (async (_u: string, init: any) => { bodies.push(JSON.parse(init.body)); return { ok: true, status: 200 }; }) as unknown as typeof fetch;
  let r = await push("https://x", "tok", "me", [a, b], { account: "", sent: {} }, ok);
  assert.equal(r.sent, 2);
  r = await push("https://x", "tok", "me", [a, { ...b, questions: 2 }], r.state, ok);
  assert.equal(r.sent, 1);
  assert.equal(bodies[1].items[0].clientId, "p:2");
  assert.equal(pending([a], r.state, "someone else").length, 1); // a different account gets everything
  const fail = (async () => ({ ok: false, status: 500 })) as unknown as typeof fetch;
  const f = await push("https://x", "tok", "me", [{ ...a, questions: 9 }], r.state, fail);
  assert.equal(f.error, "HTTP 500");
  assert.equal(pending([{ ...a, questions: 9 }], f.state, "me").length, 1); // still pending
});
