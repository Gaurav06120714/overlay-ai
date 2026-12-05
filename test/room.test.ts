import { test } from "node:test";
import assert from "node:assert/strict";
import { roomStage, roomPrompt, nextMove, practiceMove, taskPrompt, type AiSettings, type RoomTurn } from "../electron/ai";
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

test("adaptive: a thin answer gets a probe, a solid one goes deeper, and two follow-ups in a row move on", () => {
  const q = I("Explain how Python dictionaries work.");
  assert.equal(nextMove([q, C("They store key-value pairs.")], "role"), "probe", "thin: ask how it finds a value");
  const solid = C("A dict hashes the key with __hash__ to pick a slot in a table, then compares keys with __eq__. Lookups are O(1) on average because the hash points straight at the slot, and the table resizes when it gets about two thirds full so probing stays short. In my chat app I used one to map user ids to sockets.");
  assert.equal(nextMove([q, solid], "role"), "deeper", "strong: ask what happens when two keys collide");
  const probing = [q, C("Key-value pairs."), { ...I("How does it find the value for a key?"), move: "probe" as const }, C("It uses hashing.")];
  assert.equal(nextMove(probing, "role"), "probe", "one follow-up so far: still on topic");
  const twice = [...probing, { ...I("What happens when two keys hash the same?"), move: "probe" as const }, C("Not sure.")];
  assert.equal(nextMove(twice, "role"), "new_topic", "never more than two follow-ups in a row");
  assert.equal(nextMove([q, C("I don't know, I've never used Python much honestly.")], "role"), "probe", "one simpler angle first");
  assert.equal(nextMove([q, C("Hi")], "opening"), "new_topic", "no follow-ups outside the question stages");
});

test("adaptive: behavioral stories are probed until they have the candidate's own part and a result", () => {
  const q = I("Tell me about a time you disagreed with a teammate.");
  const noResult = C("We had a disagreement about whether to use Redis or Postgres for the leaderboard. We talked about it in our standup and looked at the trade-offs together, then picked one approach that we both agreed on in the end.");
  assert.equal(nextMove([q, noResult], "behavioral"), "probe");
  const full = C("My teammate wanted Postgres for the leaderboard and I wanted Redis. I built a quick benchmark with ten thousand fake scores and shared it. Redis was eight times faster, so we used it, and page load dropped from 900 to 120 milliseconds.");
  assert.equal(nextMove([q, full], "behavioral"), "new_topic");
});

test("adaptive: the prompt carries the move, and earlier questions beyond the window are listed", () => {
  const p = roomPrompt({ turns: [I("Explain how Python dictionaries work."), C("They store key-value pairs.")], elapsedMin: 7, totalMin: 15, difficulty: "normal", interviewer: "Daniel" }, base);
  assert.match(p.user, /thin or incomplete\. Ask ONE follow-up on the same point/);
  const many = Array.from({ length: 15 }, (_, i) => [I(`Old question number ${i}?`), C("Some answer that is long enough to not be thin at all, with plenty of words in it for the check here, really.")]).flat();
  const long = roomPrompt({ turns: many, elapsedMin: 7, totalMin: 15, difficulty: "normal", interviewer: "Daniel" }, base);
  assert.match(long.user, /Asked earlier \(don't repeat these\):\n- Old question number 0\?/);
});

test("adaptive practice: follow up on a weak graded answer with what was missing, push a strong one", () => {
  assert.equal(practiceMove(undefined, 0), "new_topic");
  assert.equal(practiceMove({ question: "Q", answer: "A", score: 4 }, 0), "probe");
  assert.equal(practiceMove({ question: "Q", answer: "A", score: 9 }, 1), "deeper");
  assert.equal(practiceMove({ question: "Q", answer: "A", score: 6 }, 0), "new_topic");
  assert.equal(practiceMove({ question: "Q", answer: "A", score: 3 }, 2), "new_topic", "capped at two");
  const p = taskPrompt({ kind: "question", asked: ["What is a hash map?"], last: { question: "What is a hash map?", answer: "It stores pairs.", score: 3, missing: ["how hashing finds the bucket"] }, followUps: 0 }, base);
  assert.match(p.user, /scored 3\/10/);
  assert.match(p.user, /What was missing: how hashing finds the bucket/);
  assert.match(p.user, /Ask ONE follow-up on the same point/);
});

test("voice: streamed text is spoken a sentence at a time, abbreviations don't split", () => {
  const out: string[] = [];
  const s = new Sentences(x => out.push(x));
  for (const piece of ["Thanks. So, ", "you used Redis, e.g. for ", "caching? Why ", "Redis there"]) s.push(piece);
  assert.deepEqual(out, ["Thanks.", "So, you used Redis, e.g. for caching?"]);
  s.end();
  assert.deepEqual(out, ["Thanks.", "So, you used Redis, e.g. for caching?", "Why Redis there"]);
});
