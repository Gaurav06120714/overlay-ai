import { test } from "node:test";
import assert from "node:assert/strict";
import { speakingStats as reviewStats } from "../electron/review";
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { speakingStats, paceLabel, frameRms, VoiceClock, answerDelivery, SPEECH_RMS } = require("../../renderer/speech-stats.js");

const LOUD = SPEECH_RMS * 2, QUIET = 0;
/** Feeds the clock 100 ms frames: "s" = speech, "." = silence, starting at t0. */
function play(clock: InstanceType<typeof VoiceClock>, pattern: string, t0 = 1_000_000) {
  [...pattern].forEach((c, i) => clock.hear(c === "s" ? LOUD : QUIET, t0 + i * 100));
}

test("the mock interview review and Practice use the same speaking engine", () => {
  const answers = [{ q: "Q", by: "Maya", a: "Um, so basically I built it, like, in React.", sec: 12 }];
  assert.deepEqual(reviewStats(answers), speakingStats(answers));
});

test("speech is timed from loudness: first sound to last, with long pauses", () => {
  const c = new VoiceClock();
  play(c, "...ssssssssss" + ".".repeat(35) + "sssss..."); // 1 s speech, 3.5 s silence, 0.5 s speech
  assert.equal(c.seconds, 5); // first sound to the end of the last frame: 1 + 3.5 + 0.5 s
  assert.equal(c.pauses.length, 1);
  assert.ok(c.pauses[0] >= 3000);
});

test("turning the mic off and on again adds up speaking time and isn't a pause", () => {
  const c = new VoiceClock();
  play(c, "ssssssssss", 1_000); // 1 s
  c.stop();
  play(c, "ssssssssss", 61_000); // a minute later, another 1 s
  assert.equal(c.seconds, 2);
  assert.equal(c.pauses.length, 0);
});

test("a quiet mic, or a typed answer, gives no made-up numbers", () => {
  const silent = new VoiceClock();
  play(silent, "..........");
  assert.equal(silent.seconds, 0);
  const typed = answerDelivery("I would use a hash map to count the words in one pass.", null);
  assert.equal(typed.seconds, null);
  assert.equal(typed.wpm, null);
  assert.equal(typed.pace, null);
  assert.equal(typed.longPauses, null, "pauses unknown without a microphone");
  assert.equal(typed.words, 13);
});

test("a spoken answer: pace, fillers and tips", () => {
  const c = new VoiceClock();
  play(c, "s".repeat(150)); // 15 s of speech
  const said = "Um, so basically I built a chat app, like, in React and Node. I mean it scaled to a thousand users, uh, easily.";
  const d = answerDelivery(said, c);
  assert.equal(d.seconds, 15);
  assert.equal(d.words, 23);
  assert.equal(d.wpm, 92);
  assert.equal(d.pace, "slow");
  assert.equal(d.fillers, 5); // um, basically, like, I mean, uh
  assert.equal(d.longPauses, 0);
  assert.ok(d.tips.some((t: string) => t.startsWith("a little slow")));
  assert.ok(d.tips.some((t: string) => t.startsWith("short")));
  assert.ok(d.tips.some((t: string) => t.startsWith("many filler")));
  assert.equal(speakingStats([{ a: "I like Go and you know it.", sec: 0 }]).fillers, 1, "'I like Go' isn't a filler; 'you know' is");
});

test("pace labels and loudness", () => {
  assert.equal(paceLabel(null), null);
  assert.equal(paceLabel(90), "slow");
  assert.equal(paceLabel(140), "good pace");
  assert.equal(paceLabel(190), "fast");
  assert.equal(frameRms(new Int16Array([300, -300, 300, -300])), 300);
  assert.equal(frameRms(new Int16Array(0)), 0);
});
