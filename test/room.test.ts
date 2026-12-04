import { test } from "node:test";
import assert from "node:assert/strict";
import { roomStage, roomPrompt, type AiSettings, type RoomTurn } from "../electron/ai";
import { Sentences } from "../electron/voice";

const base: AiSettings = {
  provider: "ollama", ollamaModel: "qwen2.5:7b", ollamaVisionModel: "", claudeModel: "", cloudPreset: "gemini", cloudModel: "",
  mode: "general", resume: "Built a chat app with Redis.", jobDescription: "Backend intern: Node, SQL.", name: "Asha Rao", role: "Backend Intern", company: "Acme",
};
const I = (text: string): RoomTurn => ({ who: "interviewer", text });
const C = (text: string): RoomTurn => ({ who: "candidate", text });

test("mock interview: stages follow a real interview's order by time used", () => {
  const two = [I("Hi, tell me about yourself."), C("I'm a CS student.")];
  assert.equal(roomStage({ turns: [], elapsedMin: 0, totalMin: 15 }), "opening");
  assert.equal(roomStage({ turns: two, elapsedMin: 1, totalMin: 15 }), "resume");
  assert.equal(roomStage({ turns: two, elapsedMin: 7, totalMin: 15 }), "role");
  assert.equal(roomStage({ turns: two, elapsedMin: 11, totalMin: 15 }), "behavioral");
  assert.equal(roomStage({ turns: two, elapsedMin: 13.5, totalMin: 15 }), "their_questions");
  assert.equal(roomStage({ turns: two, elapsedMin: 15, totalMin: 15 }), "closing", "time's up");
});

test("mock interview: after 'any questions for me?' it closes on a no, or after two more exchanges", () => {
  const asked = [I("Tell me about yourself."), C("Sure."), I("Do you have any questions for me?")];
  assert.equal(roomStage({ turns: [...asked, C("Yes, what does the team work on?")], elapsedMin: 13, totalMin: 15 }), "their_questions");
  assert.equal(roomStage({ turns: [...asked, C("No, I think that's all, thank you.")], elapsedMin: 13, totalMin: 15 }), "closing");
  assert.equal(roomStage({ turns: [...asked, C("What's the stack?"), I("Node and Postgres. Anything else?"), C("How big is the team?"), I("About eight people. Anything else?"), C("Hmm")], elapsedMin: 13, totalMin: 15 }), "closing");
});

test("mock interview prompt: spoken style, one question, the stage, resume and job", () => {
  const p = roomPrompt({ turns: [], elapsedMin: 0, totalMin: 30, difficulty: "tough", interviewer: "Maya" }, base);
  assert.match(p.system, /You are Maya, interviewing a candidate for Backend Intern at Acme/);
  assert.match(p.system, /no Markdown/);
  assert.match(p.system, /at most ONE question/);
  assert.match(p.system, /demanding/);
  assert.match(p.user, /about 30 minutes, and ask them to tell you a little about themselves/);
  assert.match(p.user, /Built a chat app with Redis/);
  assert.match(p.user, /Backend intern: Node, SQL/);
  const later = roomPrompt({ turns: [I("Tell me about yourself."), C("I built a chat app.")], elapsedMin: 2, totalMin: 30, difficulty: "friendly", interviewer: "Daniel" }, base);
  assert.match(later.user, /You: Tell me about yourself\.\nCandidate: I built a chat app\./);
  assert.match(later.user, /About 28 of 30 minutes left/);
  assert.match(later.user, /resume/);
});

test("voice: streamed text is spoken a sentence at a time, abbreviations don't split", () => {
  const out: string[] = [];
  const s = new Sentences(x => out.push(x));
  for (const piece of ["Thanks. So, ", "you used Redis, e.g. for ", "caching? Why ", "Redis there"]) s.push(piece);
  assert.deepEqual(out, ["Thanks.", "So, you used Redis, e.g. for caching?"]);
  s.end();
  assert.deepEqual(out, ["Thanks.", "So, you used Redis, e.g. for caching?", "Why Redis there"]);
});
