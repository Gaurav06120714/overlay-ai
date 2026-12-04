import test from "node:test";
import assert from "node:assert/strict";
import { speakingStats, parseReview, recapMarkdown, weakQuestions, type ReviewMeta } from "../electron/review";
import { syncReview } from "../electron/sync";
import { panelSpeaker, roomPrompt, type AiSettings, type RoomTurn } from "../electron/ai";

const meta: ReviewMeta = {
  minutes: 15, difficulty: "normal", voice: "panel", leftRoom: 0, elapsedSec: 900,
  answers: [
    { q: "Tell me about yourself", by: "Maya", a: "Um, I'm a CS student, you know, and I built a chat app with Redis for my college fest that handled real users.", sec: 10 },
    { q: "How did you scale it?", by: "Daniel", a: "Caching.", sec: 2 },
    { q: "Why us?", by: "Maya", a: "", sec: 0 },
  ],
};

test("review: speaking stats count fillers, pace from timed answers and very short answers", () => {
  const s = speakingStats(meta.answers);
  assert.equal(s.fillers, 2);
  assert.deepEqual(s.topFillers.map(([w]) => w).sort(), ["um", "you know"]);
  assert.equal(s.wpm, 138, "23 words in 10 s; the 2 s answer is too short to time");
  assert.equal(s.shortAnswers, 2, "'Caching.' and the empty answer");
  assert.equal(speakingStats([{ q: "q", by: "x", a: "hi there", sec: 4 }]).wpm, null, "under 10 s in all: no pace");
});

test("review: parseReview pads questions, clamps scores, maps loose verdicts and drops empty days", () => {
  const reply = 'Here you go: {"score": 140, "verdict": "No Hire", "why": "Thin answers.", "questions": [{"score": 8, "well": "Clear", "wrong": "", "better": "I built..."}, {"score": 0, "wrong": "One word"}],'
    + ' "roadmap": [{"focus": "Scaling", "tasks": ["Read about Redis", ""]}, {"focus": "Empty", "tasks": []}]}';
  const r = parseReview(reply, meta, "Ollama", 1);
  assert.equal(r.score, 100);
  assert.equal(r.verdict, "no_hire");
  assert.equal(r.questions.length, 3, "one per answer even when the model skipped one");
  assert.equal(r.questions[1].score, 1);
  assert.equal(r.questions[2].score, null);
  assert.deepEqual(r.roadmap, [{ day: 1, focus: "Scaling", tasks: ["Read about Redis"] }]);
  assert.equal(parseReview('{"verdict":"unknown","questions":[{"score":7}]}', meta, "x").verdict, "hire", "70 → hire, not 'no' inside 'unknown'");
  const byN = parseReview('{"questions":[{"n":2,"score":3,"wrong":"Too short."},{"n":3,"score":2}]}', meta, "x");
  assert.deepEqual(byN.questions.map(q => q.score), [null, 3, 2], "numbered entries land on their own answer even when one is skipped");
  const named = parseReview('{"questions":[{"n":1,"score":5}],"roadmap":[{"focus":"f","tasks":["Redo question 2 out loud","Redo question 9"]}]}', meta, "x");
  assert.deepEqual(named.roadmap[0].tasks, ['Redo the question "How did you scale it?" out loud', "Redo question 9"], "numbers become the question's words");
  const greet = parseReview('{"questions":[{"n":1,"score":5}],"roadmap":[{"focus":"f","tasks":["Redo question 1"]}]}',
    { ...meta, answers: [{ q: "Hi Asha, I'm Maya from HR. Could you start by telling us about yourself?", by: "Maya", a: "x", sec: 1 }] }, "x");
  assert.equal(greet.roadmap[0].tasks[0], 'Redo the question "Could you start by telling us about yourself?"', "the greeting is dropped");
  const two = parseReview('{"questions":[{"n":1,"score":5}],"roadmap":[{"focus":"f","tasks":["Redo question 1"]}]}',
    { ...meta, answers: [{ q: "Tell me about a time you disagreed with a teammate. What happened?", by: "Maya", a: "x", sec: 1 }] }, "x");
  assert.equal(two.roadmap[0].tasks[0], 'Redo the question "Tell me about a time you disagreed with…"', "a short follow-up keeps the whole question");
  assert.throws(() => parseReview("sorry, I can't", meta, "x"));
  assert.throws(() => parseReview("{}", meta, "x"), /empty/);
});

test("review: recap Markdown and the weak questions to retake", () => {
  const r = parseReview('{"score":55,"verdict":"no_hire","why":"Short.","star":"No results.","questions":[{"score":7,"better":"I built a chat app."},{"score":3,"wrong":"Too short."},{"score":2,"wrong":"Said nothing."}],"roadmap":[]}', meta, "x");
  const md = recapMarkdown(r, meta);
  assert.match(md, /^\*\*55\/100 · No hire\.\*\* Short\./);
  assert.match(md, /## Questions asked\n1\. Tell me about yourself/);
  assert.match(md, /\*\*1\. Tell me about yourself\*\*\n\nI built a chat app\./);
  assert.match(md, /## Work on\n- Said nothing\.\n- Too short\.\n- No results\./);
  assert.deepEqual(weakQuestions(r, meta), ["Why us?", "How did you scale it?"]);
});

test("review: what goes to the website is the score, the call and the plan with ticks", () => {
  const r = parseReview('{"score":70,"verdict":"hire","why":"Good.","questions":[{"score":7}],"roadmap":[{"focus":"A","tasks":["a1","a2"]},{"focus":"B","tasks":["b1"]}]}', meta, "x");
  const s = syncReview({ review: r, done: [[true, false]] })!;
  assert.deepEqual(s.roadmap, [{ day: 1, focus: "A", tasks: ["a1", "a2"], done: [true, false] }, { day: 2, focus: "B", tasks: ["b1"], done: [false] }]);
  assert.equal(s.fillers, 2);
  assert.equal(syncReview({ meta } as never), null);
  assert.equal(syncReview(null), null);
});

test("panel: Daniel takes the resume and role questions, Maya the rest, and says when he takes over", () => {
  const panel = { hr: "Maya", tech: "Daniel" };
  assert.equal(panelSpeaker("opening", panel), "Maya");
  assert.equal(panelSpeaker("resume", panel), "Daniel");
  assert.equal(panelSpeaker("role", panel), "Daniel");
  assert.equal(panelSpeaker("behavioral", panel), "Maya");
  const s: AiSettings = {
    provider: "ollama", ollamaModel: "qwen2.5:7b", ollamaVisionModel: "", claudeModel: "", cloudPreset: "gemini", cloudModel: "",
    mode: "general", resume: "Built a chat app.", jobDescription: "Backend intern.", name: "Asha", role: "Backend Intern", company: "Acme",
  };
  const turns: RoomTurn[] = [{ who: "interviewer", text: "Hi, I'm Maya.", by: "Maya" }, { who: "candidate", text: "I'm a student." }];
  const p = roomPrompt({ turns, elapsedMin: 2, totalMin: 15, difficulty: "normal", interviewer: "Daniel", panel }, s);
  const all = JSON.stringify(p);
  assert.match(all, /Daniel/);
  assert.match(all, /taking over from Maya/);
});
