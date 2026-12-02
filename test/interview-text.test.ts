import { test } from "node:test";
import assert from "node:assert/strict";
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { isQuestion, prepQuestions, feedbackScore } = require("../../renderer/interview-text.js");

test("auto-answer spots questions, including ones without a question mark", () => {
  for (const q of [
    "Tell me about a project you built and the hardest problem you solved.",
    "What is the difference between a process and a thread",
    "Okay, so how would you design a URL shortener?",
    "Walk me through your resume.",
    "Can you reverse a linked list in place?",
    "Your internship was at a startup?",
  ]) assert.equal(isQuestion(q), true, q);
});

test("auto-answer ignores small talk and short fillers", () => {
  for (const s of ["Okay?", "Right, makes sense.", "Great, thanks for that.", "Let me share my screen.", "I see, interesting."])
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
