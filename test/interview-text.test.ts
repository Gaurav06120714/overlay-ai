import { test } from "node:test";
import assert from "node:assert/strict";
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { isQuestion, prepQuestions, feedbackScore, callSummary } = require("../../renderer/interview-text.js");

test("auto-answer spots questions, including ones without a question mark", () => {
  for (const q of [
    "Tell me about a project you built and the hardest problem you solved.",
    "What is the difference between a process and a thread",
    "Okay, so how would you design a URL shortener?",
    "Walk me through your resume.",
    "Can you reverse a linked list in place?",
    "Your internship was at a startup?",
    // the question after a remark in the same line
    "That's a great answer. So why did you pick React over Vue",
    "Okay, great, so take me through how you'd cache this.",
    // asking without a question word
    "I'd love to hear about a time you disagreed with your manager.",
    "I'm curious how you would scale this to a million users.",
    "Go ahead and write a function that merges two sorted arrays.",
    "Let's say the database goes down during checkout.",
  ]) assert.equal(isQuestion(q), true, q);
});

test("auto-answer ignores small talk and short fillers", () => {
  for (const s of ["Okay?", "Right, makes sense.", "Great, thanks for that.", "Let me share my screen.", "I see, interesting.",
    "Which is why we moved the team to Go last year.", "What we do here is mostly backend work.", "We use Kafka. It handles our events.", ""])
    assert.equal(isQuestion(s), false, s);
});

test("likely questions are read from the numbered list", () => {
  const md = "1. **Tell me about your ML project?**\n   - used XGBoost\n2. **Why this company?**\n   - mission\n\n3) How do you handle deadlines?\n   - plan";
  assert.deepEqual(prepQuestions(md), ["Tell me about your ML project?", "Why this company?", "How do you handle deadlines?"]);
  assert.deepEqual(prepQuestions(""), []);
  // A small model sometimes copies the format's placeholder; it must never become a practice question.
  assert.deepEqual(prepQuestions("1. **The question?**\n   - talking point\n2. **What did you build at SkillCraft?**"), ["What did you build at SkillCraft?"]);
});

test("practice score is read from the feedback", () => {
  assert.equal(feedbackScore("**Score: 7/10**\n### What worked"), 7);
  assert.equal(feedbackScore("Score: 10 / 10"), 10);
  assert.equal(feedbackScore("**Score:** 4/10"), 4);
  assert.equal(feedbackScore("No score here"), null);
});

test("after-call summary: length, questions from the recap (else the answers), work-on points", () => {
  const name = "2026-12-02 12-18 Acme.md";
  const start = new Date(2026, 11, 2, 12, 18).getTime();
  const body = "# Interview\n\n## Answers\n\n### 1. Why Go?\nx\n\n### 2. Tell me about Kafka\ny\n";
  const before = callSummary(name, body, start + 34 * 60_000);
  assert.deepEqual(before, { minutes: 34, questions: ["Why Go?", "Tell me about Kafka"], workOn: [], hasRecap: false });
  const recap = "\n## Recap\n_Ollama_\n\n## Questions asked\n1. Why Go?\n2. **How** do you scale Kafka?\n3. Any questions for us?\n## Stronger answers\n- skip me\n## Work on\n1. Give numbers\n2. Shorter intros\n";
  const after = callSummary(name, body + recap, start + 34 * 60_000);
  assert.deepEqual(after.questions, ["Why Go?", "How do you scale Kafka?", "Any questions for us?"]);
  assert.deepEqual(after.workOn, ["Give numbers", "Shorter intros"]);
  assert.equal(after.hasRecap, true);
  assert.equal(callSummary("notes.md", body, start).minutes, null);
  assert.equal(callSummary(name, body, start + 8 * 3600_000).minutes, null); // too long to be a call: unknown
});
