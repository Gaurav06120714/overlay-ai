import { test } from "node:test";
import assert from "node:assert/strict";
import { coachDigest, coachPrompt, parseCoach, coachBasis, coachHabit, type CoachRun } from "../electron/coach";
import type { Review } from "../electron/review";
// eslint-disable-next-line @typescript-eslint/no-require-imports
const R = require("../../docs/readiness.js");

const runs: CoachRun[] = [
  { started: 1, mode: "coding", rounds: [
    { question: "How does a hash map work?", score: 4, seconds: 60, gaps: ["collision handling", "resizing"], words: 80, wpm: 95, fillers: 6 },
    { question: "Reverse a linked list.", score: 8, seconds: 90 },
    { question: "Find duplicates in an array.", score: 5, seconds: 70, gaps: ["time complexity"] }] },
  { started: 2, mode: "general", rounds: [
    { question: "What is an index in SQL?", score: 6, seconds: 50, gaps: ["B-tree"], words: 60, wpm: 105, fillers: 3 },
    { question: "REST vs GraphQL?", score: 7, seconds: 40 }, { question: "Skipped", score: null, seconds: 0 }] },
];
const review = { score: 62, verdict: "no_hire", at: 5, stats: { wpm: 170, fillersPer100: 4.2, shortAnswers: 3 },
  questions: [{ score: 3, wrong: "No result in the conflict story.", well: "", better: "" }, { score: 8, wrong: "Minor.", well: "", better: "" }] } as unknown as Review;
const answers = runs.flatMap(r => r.rounds.filter(x => x.score != null).map(x => ({ mode: r.mode, score: x.score, started: r.started })));
const ready = R.readiness({ answers, mocks: [{ score: 62, at: 5 }], role: "Backend Intern" });

test("coach: the digest is only the candidate's real results", () => {
  const d = coachDigest(runs, [review], ready)!;
  assert.match(d, /Readiness for a software engineering interview: \d+\/100/);
  assert.match(d, /\[Coding\] "How does a hash map work\?" 4\/10: collision handling; resizing/);
  assert.match(d, /\[Coding\] "Find duplicates in an array\." 5\/10: time complexity/);
  assert.doesNotMatch(d, /Reverse a linked list/, "a strong answer with no gaps isn't a weak point");
  assert.match(d, /from 2 spoken practice answers: 100 words a minute on average \(slow\), 6\.4 filler words per 100 words/);
  assert.match(d, /62\/100 \(no hire\), 170 words a minute \(fast\), 4\.2 fillers per 100 words, 3 short answers\. Weak points: No result in the conflict story\./);
  assert.doesNotMatch(d, /Minor\./, "only weak mock answers are listed");
  assert.match(d, /Not practised yet: .*Behavioral/);
  assert.equal(coachBasis(runs, [review]), 6, "5 graded answers + 1 mock review");
});

test("coach: the speaking habit comes from the numbers, not the AI", () => {
  assert.match(coachHabit(runs, [review]), /^Filler words: 6\.4 per 100 words in your spoken practice answers/);
  const calm = runs.map(r => ({ ...r, rounds: r.rounds.map(x => ({ ...x, fillers: 0 })) }));
  assert.match(coachHabit(calm, []), /^Pace: 100 words a minute is slow \(aim for 110 to 160\)/);
  assert.match(coachHabit([], [review]), /^Filler words: 4\.2 per 100 words in your last mock interview/);
  const good = { ...review, stats: { wpm: 130, fillersPer100: 1, shortAnswers: 0 } } as unknown as Review;
  assert.equal(coachHabit([], [good]), "", "nothing to fix → no habit");
  assert.equal(parseCoach('{"focus":[{"title":"T","drill":"D"}],"questions":["Q"],"habit":"made up"}', "x", 1, "").habit, "", "the AI can't add a habit");
});

test("coach: no plan from too little data", () => {
  const few = R.readiness({ answers: answers.slice(0, 2), mocks: [], role: "Backend Intern" });
  assert.equal(coachDigest(runs, [], few), null);
});

test("coach: the prompt forbids invented results and asks for evidence and drills", () => {
  const p = coachPrompt("digest", "Role: Backend Intern");
  assert.match(p.system, /Use only the data you are given\. Never invent/);
  assert.match(p.system, /"evidence": the real numbers/);
  assert.match(p.system, /don't say a company asks them/);
  assert.match(p.user, /Role: Backend Intern\n\nTheir results:\ndigest/);
});

test("coach: the reply is read strictly", () => {
  const c = parseCoach('```json\n{"summary":"S","focus":[{"title":"Hash maps","evidence":"4/10","drill":"Explain collisions"},{"title":"","drill":"x"}],"questions":["Q1","Q2","Q3","Q4","Q5","Q6"],"habit":""}\n```', "qwen", 6);
  assert.equal(c.focus.length, 1, "items without a title are dropped");
  assert.equal(c.questions.length, 5);
  assert.equal(c.basis, 6);
  assert.throws(() => parseCoach("not json", "x", 1), /couldn't be read/);
  assert.throws(() => parseCoach('{"summary":"S","focus":[],"questions":["Q"]}', "x", 1), /incomplete/);
});
