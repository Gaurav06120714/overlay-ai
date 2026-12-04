// Small text helpers shared by the popup (auto-answer) and the main window (practice). Unit-tested in test/interview-text.test.ts.

const ASKING = /^(what|why|how|when|where|which|who|whom|whose|can|could|would|will|do|does|did|is|are|was|were|have|has|should|tell me|tell us|walk me|walk us|talk me|take me|describe|explain|give me|share|name|imagine|suppose|design|implement|write|solve|compare|define|let's talk|let's say|say you|how about|what about|so tell)\b/i;
// Asking without a question word: "I'd love to hear about…", "I'm curious how you'd…", "Go ahead and code…".
const INDIRECT = /\b(i'?d (like|love) (you )?to (hear|know|understand|see)|i'?m (curious|interested) (about|in|how|what|why|whether)|i want(ed)? to (hear|know|understand)|i'?m wondering|go ahead and|your (thoughts|approach) on)\b/i;
const FILLER = /^(ok(ay)?|so|alright|right|great|and|now|well|cool|nice|perfect|got it|thanks|thank you)[,.!]?\s+/i;

/** One sentence: does it ask something? */
function asks(s) {
  let t = s.trim();
  for (let i = 0; i < 3 && FILLER.test(t); i++) t = t.replace(FILLER, ""); // "Okay, great, so how…"
  if (t.split(/\s+/).length < 3) return false; // "Okay?", "Right?" aren't questions to answer
  if (/^(which (is why|means)|what (we|i) (do|did|use|have)\b)/i.test(t) && !/\?\s*$/.test(t)) return false; // statements
  return /\?\s*$/.test(t) || ASKING.test(t) || INDIRECT.test(t);
}

/** Does this transcribed line ask something the user should answer? Used to answer automatically.
 *  A line can hold several sentences ("That's great. So why React?"): the question is usually the last one or two. */
function isQuestion(text) {
  const parts = String(text).match(/[^.!?]+[.!?]*/g) || [];
  return parts.slice(-2).some(asks);
}

/** The questions from a "Likely questions" list ("1. **Question?**" lines). */
function prepQuestions(md) {
  return [...String(md).matchAll(/^\s*\d+[.)]\s+(.+)$/gm)].map(m => m[1].replace(/\*\*/g, "").trim())
    .filter(q => q.length > 8 && !/^(the |your |a )?(question|talking point)s?\b/i.test(q)); // a small model may copy a format placeholder
}

/** The score from practice feedback ("**Score: 7/10**"), or null. */
function feedbackScore(md) {
  const m = /score:?\**\s*(\d{1,2})\s*\/\s*10/i.exec(String(md));
  return m ? Math.min(10, Number(m[1])) : null;
}

/**
 * The after-call card for a session file: how long it ran (file name's start → last save), the questions asked
 * (the AI recap's list, else the answered ones) and the recap's "Work on" points.
 */
function callSummary(name, md, mtime) {
  const [body, recap = ""] = String(md).split("\n## Recap\n");
  const section = h => ((recap.split(/^## /m).find(s => s.toLowerCase().startsWith(h)) || "").split("\n").slice(1)
    .map(l => l.match(/^(?:\d+[.)]|[-*])\s+(.+)/)?.[1].replace(/\*\*/g, "").trim()).filter(Boolean));
  const asked = section("questions asked");
  const questions = asked.length ? asked : [...body.matchAll(/^### \d+\. (.+)$/gm)].map(m => m[1].trim());
  const m = String(name).match(/^(\d{4})-(\d\d)-(\d\d) (\d\d)-(\d\d)/);
  const minutes = m ? Math.round((mtime - new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5])) / 60000) : NaN;
  return { minutes: minutes >= 1 && minutes <= 360 ? minutes : null, questions: questions.slice(0, 20), workOn: section("work on").slice(0, 5), hasRecap: !!recap.trim() };
}

if (typeof module !== "undefined") module.exports = { isQuestion, prepQuestions, feedbackScore, callSummary };
