import { test } from "node:test";
import assert from "node:assert/strict";
// eslint-disable-next-line @typescript-eslint/no-require-imports
const E = require("../../docs/evaluate.js");
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { feedbackScore } = require("../../renderer/interview-text.js");

/** A model reply scoring every rubric part `k` (or per key), communication `c`. */
function reply(type: string, k: number | Record<string, number>, c = 7, extra: Record<string, unknown> = {}) {
  const dims = Object.fromEntries(E.RUBRICS[type].map(([key]: [string]) => [key, { score: typeof k === "number" ? k : k[key] ?? 5, why: `${key} reason` }]));
  const comm = Object.fromEntries(E.COMMUNICATION.map(([key]: [string]) => [key, { score: c, why: "ok" }]));
  return JSON.stringify({ dimensions: dims, communication: comm, well: ["clear example"], missing: [], incorrect: [], concepts: [], better: "I would…", next: ["practise X"], ...extra });
}
const ANSWER = "A hash map stores key value pairs and finds them by hashing the key into a bucket.";

test("each interview type gets its own rubric in the prompt, with the shared scale", () => {
  for (const [type, key] of [["technical", "understanding"], ["coding", "edge_cases"], ["behavioral", "actions"], ["system_design", "tradeoffs"], ["hr", "fit"], ["general", "impact"]]) {
    const p = E.evalPrompt({ type, question: "Q?", answer: "A" });
    assert.match(p.system, new RegExp(`"${key}"`), type);
    assert.match(p.system, /Confidence is not correctness/);
    assert.match(p.system, /"clarity"/, "communication is scored separately");
  }
  assert.equal(E.typeOf("unknown"), "general");
  assert.match(E.evalPrompt({ type: "hr", question: "Q", answer: "" }).user, /\(no answer\)/);
});

test("the overall score is computed from the parts: 80% knowledge (weighted), 20% communication", () => {
  // technical weights: correctness 3, understanding 2, completeness 2, depth 1, examples 1, relevance 1
  const e = E.parseEvaluation(reply("technical", { correctness: 8, understanding: 6, completeness: 6, depth: 4, examples: 4, relevance: 10 }, 5), "technical", ANSWER);
  assert.equal(e.knowledge, 6.6); // (24+12+12+4+4+10)/10
  assert.equal(e.communication, 5);
  assert.equal(e.overall, 6); // 6.6*0.8 + 5*0.2 = 6.28
  assert.equal(e.dims[0].why, "correctness reason");
});

test("the same marks always give the same score", () => {
  const text = reply("behavioral", 6, 8);
  assert.deepEqual(E.parseEvaluation(text, "behavioral", ANSWER), E.parseEvaluation(text, "behavioral", ANSWER));
});

test("a confident but wrong answer can't score well, however well it's said", () => {
  const text = reply("technical", { correctness: 2, understanding: 9, completeness: 9, depth: 9, examples: 9, relevance: 9 }, 10,
    { incorrect: ["Says hash maps keep keys sorted: they don't, a tree map does."] });
  const e = E.parseEvaluation(text, "technical", ANSWER);
  assert.ok(e.overall <= 5, `scored ${e.overall}`);
  assert.equal(e.knowledge, 4);
  assert.match(e.caps.join(), /core idea was wrong/);
  assert.equal(e.incorrect.length, 1);
});

test("good delivery can't rescue weak content", () => {
  const e = E.parseEvaluation(reply("general", 3, 10), "general", ANSWER);
  assert.equal(e.knowledge, 3);
  assert.equal(e.overall, 4); // 3*0.8 + 10*0.2 = 4.4, held to knowledge + 1
});

test("no real answer scores 0", () => {
  const e = E.parseEvaluation(reply("hr", 8), "hr", "  ");
  assert.equal(e.overall, 0);
  assert.match(e.caps.join(), /no real answer/);
});

test("unreadable or half-empty replies are refused, not guessed", () => {
  assert.throws(() => E.parseEvaluation("Sure! Here is my evaluation.", "technical", ANSWER), /couldn't be read/);
  assert.throws(() => E.parseEvaluation(JSON.stringify({ dimensions: { correctness: { score: 7 } } }), "technical", ANSWER), /incomplete/);
  // Code fences and chatter around the JSON are fine; scores are clamped to 0-10.
  const e = E.parseEvaluation("```json\n" + reply("coding", 14) + "\n```", "coding", ANSWER);
  assert.ok(e.dims.every((d: { score: number }) => d.score === 10));
});

test("the Markdown shows every part and keeps the score line history reads", () => {
  const e = E.parseEvaluation(reply("system_design", 7, 6, { missing: ["No caching layer"], concepts: ["consistent hashing"] }), "system_design", ANSWER);
  const md = E.evaluationMarkdown(e);
  assert.equal(feedbackScore(md), e.overall);
  assert.match(md, /\*\*Trade-offs 7\/10\*\*: tradeoffs reason/);
  assert.match(md, /### What was missing\n- No caching layer/);
  assert.match(md, /### Concepts not mentioned\n- consistent hashing/);
  assert.doesNotMatch(md, /### Incorrect/, "empty sections are left out");
});
