// Small text helpers shared by the popup (auto-answer) and the main window (practice). Unit-tested in test/interview-text.test.ts.

const ASKING = /^(what|why|how|when|where|which|who|whom|whose|can|could|would|will|do|does|did|is|are|was|were|have|has|should|tell me|walk me|talk me|describe|explain|give me|share|name|imagine|suppose|design|implement|write|solve|compare|define|let's talk|so tell)\b/i;

/** Does this transcribed line ask something the user should answer? Used to answer automatically. */
function isQuestion(text) {
  const t = String(text).trim().replace(/^(ok(ay)?|so|alright|right|great|and|now|well|cool|thanks|thank you)[,.!]?\s+/i, "");
  if (t.split(/\s+/).length < 3) return false; // "Okay?", "Right?" aren't questions to answer
  return /\?\s*$/.test(t) || ASKING.test(t);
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

if (typeof module !== "undefined") module.exports = { isQuestion, prepQuestions, feedbackScore };
