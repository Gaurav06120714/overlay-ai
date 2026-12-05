import { test } from "node:test";
import assert from "node:assert/strict";
// eslint-disable-next-line @typescript-eslint/no-require-imports
const R = require("../../docs/readiness.js");

const ans = (mode: string, scores: number[], t0 = 0) => scores.map((score, i) => ({ mode, score, started: t0 + i }));

test("readiness: too little data gives no score, and says what to practise", () => {
  const none = R.readiness({ answers: [], mocks: [], role: "Backend Intern" });
  assert.equal(none.score, null);
  assert.match(none.next, /Grade 5 more answers, ideally in Coding and Technical questions/);
  const narrow = R.readiness({ answers: ans("hr", [8, 8, 8, 8, 8, 8]), role: "Backend Intern" }); // HR is 5% of an engineering interview
  assert.equal(narrow.score, null, "six HR answers don't make an engineer ready");
  assert.match(narrow.next, /cover 5% of what a software engineering interview tests/);
});

test("readiness: weighted by the role, recent answers count more, reasons are given", () => {
  const r = R.readiness({ answers: [...ans("coding", [4, 4, 4, 4, 4]), ...ans("general", [8, 8, 8, 8, 8])], role: "Software Engineer" });
  assert.equal(r.profile, "software");
  assert.equal(r.score, 58, "(0.3×40 + 0.25×80) / 0.55");
  assert.equal(r.band, "Needs work");
  assert.equal(r.confidence, "medium");
  assert.ok(r.reasons.some((x: string) => /Weakest: Coding \(40\)/.test(x)));
  assert.ok(r.reasons.some((x: string) => /Not practised yet: Behavioral/.test(x)));
  const improving = R.readiness({ answers: ans("coding", [2, 2, 2, 9, 9]).concat(ans("general", [7, 7, 7, 7, 7])), role: "Software Engineer" });
  const coding = improving.areas.find((a: { key: string }) => a.key === "coding");
  assert.ok(coding.skill > 60, `latest answers dominate: ${coding.skill}`);
});

test("readiness: role profiles, and mock interviews count as their own area", () => {
  assert.equal(R.profileOf("Senior Backend Engineer"), "senior");
  assert.equal(R.profileOf("Product Manager"), "other");
  assert.equal(R.profileOf(""), "software");
  const pm = R.readiness({ answers: ans("coding", [10, 10, 10, 10, 10]), role: "Product Manager" });
  assert.equal(pm.score, null, "coding doesn't count for a product manager");
  const r = R.readiness({ answers: ans("behavioral", [6, 6, 6, 6, 6]), mocks: [{ score: 70, at: 1 }, { score: 80, at: 2 }], role: "Product Manager" });
  assert.equal(r.areas.find((a: { key: string }) => a.key === "mock").skill, 77, "newer mock counts double");
  assert.equal(r.score, 68, "(0.3×60 + 0.25×77) / 0.55");
});

test("readiness: same data, same score; unknown types fold into technical questions", () => {
  const data = { answers: [...ans("coding", [5, 6, 7, 8, 9]), ...ans("weird", [6, 6, 6, 6, 6])], role: "SDE" };
  assert.deepEqual(R.readiness(data), R.readiness(data));
  assert.equal(R.readiness(data).areas.find((a: { key: string }) => a.key === "general").n, 5);
});
