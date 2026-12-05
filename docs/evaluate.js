// One answer evaluator for every page: Practice in the Mac app, the mock interview review, and practice on the web.
// The AI scores each part of a type-specific rubric and lists what was missing or wrong (JSON); the overall score is
// worked out here from those parts, so the same marks always give the same score and a confident but wrong answer
// can't score well. Plain JS: the website serves this file, and the Mac app packages and requires the same one.
(() => {
  // [key, label, weight, what earns the marks]
  const RUBRICS = {
    technical: [
      ["correctness", "Correctness", 3, "every claim is technically right; any wrong statement costs heavily"],
      ["understanding", "Understanding", 2, "explains how and why it works, not just what it is"],
      ["completeness", "Completeness", 2, "covers the key points the question needs"],
      ["depth", "Depth", 1, "goes beyond the textbook line: internals, limits, trade-offs"],
      ["examples", "Practical examples", 1, "a concrete example or real use"],
      ["relevance", "Relevance", 1, "answers the question that was asked"],
    ],
    coding: [
      ["correctness", "Correctness", 3, "the approach actually solves the problem for all inputs"],
      ["algorithm", "Algorithm choice", 2, "a fitting data structure and algorithm, better than brute force where one exists"],
      ["complexity", "Time and space complexity", 2, "states both complexities, and they are right"],
      ["edge_cases", "Edge cases", 2, "names the edge cases (empty, one item, duplicates, overflow, limits) and handles them"],
      ["testing", "Testing and code quality", 1, "how they'd test it, clean structure, clear names"],
    ],
    behavioral: [
      ["situation", "Situation", 1, "a specific, real situation with enough context"],
      ["task", "Task", 1, "their own goal or responsibility is clear"],
      ["actions", "Personal actions", 3, "what they did themselves (\"I\", not \"we\"), step by step"],
      ["result", "Measurable result", 2, "the outcome, with numbers or a concrete effect"],
      ["reflection", "Reflection", 1, "what they learned or would do differently"],
      ["relevance", "Relevance", 1, "the story fits the question"],
    ],
    system_design: [
      ["requirements", "Requirements", 2, "clarifies functional and non-functional requirements and scale"],
      ["architecture", "Architecture", 2, "clear components and how requests flow between them"],
      ["scalability", "Scalability and performance", 2, "how it scales: caching, sharding, load balancing, hot spots"],
      ["data", "Data model and storage", 1, "a sensible schema and choice of database"],
      ["reliability", "Reliability", 1, "failures, replication, consistency"],
      ["tradeoffs", "Trade-offs", 2, "names the trade-offs of the choices made"],
    ],
    hr: [
      ["relevance", "Answers the question", 2, "a direct answer, not a dodge"],
      ["specificity", "Specific and honest", 2, "concrete, true details from their own background"],
      ["fit", "Fit and motivation", 2, "links them to this role and company"],
      ["professionalism", "Professionalism", 1, "positive, realistic, no red flags"],
    ],
    general: [
      ["relevance", "Answers the question", 2, "a direct answer to what was asked"],
      ["specificity", "Specific evidence", 2, "real projects, numbers and details from their background"],
      ["impact", "Impact", 2, "what changed because of them"],
      ["fit", "Fit for the role", 1, "connects to the role they're interviewing for"],
    ],
  };
  const COMMUNICATION = [
    ["clarity", "Clarity", 1, "easy to follow, precise words"],
    ["structure", "Structure", 1, "a clear order: the point first, then support"],
    ["conciseness", "Conciseness", 1, "no rambling or repetition"],
  ];
  /** Practice / interview modes → rubric. "technical" is the web's "Technical concepts". */
  const typeOf = mode => (RUBRICS[mode] ? mode : "general");

  /** The fixed scale and rules every score follows (also used by the mock interview review). */
  const SCORING_RULES = `Score on this fixed scale, the same way every time:
0 = nothing relevant or no answer · 1-2 = wrong or off-topic · 3-4 = major gaps or a wrong core idea · 5-6 = partly right, important parts missing · 7-8 = solid and correct, minor gaps · 9-10 = complete, precise and insightful (rare).
- Most real answers land between 4 and 7. Don't give high scores to be kind.
- Confidence is not correctness: a fluent answer with a wrong core claim scores 3 or lower on correctness.
- Judge knowledge and communication separately: a clear but wrong answer scores high on clarity and low on correctness.
- If an answer is ambiguous, give partial credit and say what was unclear; don't assume the best or the worst.
- The answer may come from speech recognition: ignore transcription slips, judge the content.`;

  /** Prompt for one answer. `delivery` is how it was spoken, measured on the device (pace, fillers), or "". */
  function evalPrompt({ type, question, answer, context = "", delivery = "" }) {
    const t = typeOf(type), dims = RUBRICS[t];
    const list = rows => rows.map(([k, label, , what]) => `- "${k}" (${label}): ${what}`).join("\n");
    const shape = `{"dimensions": {${dims.map(([k]) => `"${k}": {"score": 0-10, "why": "..."}`).join(", ")}},
 "communication": {${COMMUNICATION.map(([k]) => `"${k}": {"score": 0-10, "why": "..."}`).join(", ")}},
 "well": ["what they did well"], "missing": ["important things they left out"], "incorrect": ["each wrong statement, then the correct fact"],
 "concepts": ["key concepts or terms they never mentioned"], "better": "the stronger answer", "next": ["specific things to practise"]}`;
    return {
      system: `You are a rigorous interviewer grading one ${t.replace("_", " ")} interview answer against a rubric. Reply with JSON only, in exactly this shape:
${shape}
Rubric, knowledge (score each 0-10):
${list(dims)}
Communication (score each 0-10):
${list(COMMUNICATION)}
${SCORING_RULES}
- Every "why" says what earned or cost the marks, in one sentence. Lists have 0-3 short items; use [] when there's nothing (an empty "incorrect" is normal).
- "better": what a strong candidate would say in about 45 seconds, first person. Use only facts from their resume or their own answer; never invent employers, projects, numbers or results. Where a detail would help, use a [placeholder].`,
      user: `${context || "No resume or job description was given."}\n\nQuestion: ${question}\n\nCandidate's answer: ${String(answer || "").trim() || "(no answer)"}` +
        (delivery ? `\n\nMeasured while they spoke (facts, don't contradict them): ${delivery}` : ""),
    };
  }

  const str = (v, max = 600) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  const list = v => (Array.isArray(v) ? v.map(x => str(x, 300)).filter(Boolean).slice(0, 4) : []);
  const score = v => { const n = Number(v?.score ?? v); return Number.isFinite(n) ? Math.min(10, Math.max(0, Math.round(n))) : null; };
  const round1 = n => Math.round(n * 10) / 10;

  /** The model's JSON → a checked evaluation with the overall score computed here. Throws when it isn't usable. */
  function parseEvaluation(text, type, answer = "x") {
    const t = typeOf(type);
    let j;
    try { const s = String(text), a = s.indexOf("{"), b = s.lastIndexOf("}"); j = JSON.parse(s.slice(a, b + 1)); }
    catch { throw new Error("The AI's evaluation couldn't be read. Try again."); }
    const rows = (defs, src) => defs.map(([key, label, weight]) => ({ key, label, weight, score: score(src?.[key]), why: str(src?.[key]?.why, 300) }));
    const dims = rows(RUBRICS[t], j.dimensions), comm = rows(COMMUNICATION, j.communication);
    const scored = dims.filter(d => d.score != null);
    if (scored.length < Math.ceil(dims.length / 2)) throw new Error("The AI's evaluation was incomplete. Try again.");
    const weight = scored.reduce((s, d) => s + d.weight, 0);
    let knowledge = scored.reduce((s, d) => s + d.score * d.weight, 0) / weight;
    const commScored = comm.filter(d => d.score != null);
    const communication = commScored.length ? commScored.reduce((s, d) => s + d.score, 0) / commScored.length : null;
    const incorrect = list(j.incorrect);
    const correctness = dims.find(d => d.key === "correctness");
    const caps = [];
    // A wrong core idea caps the whole answer, however well it was said.
    if (incorrect.length && correctness?.score != null && correctness.score <= 3) { knowledge = Math.min(knowledge, 4); caps.push("capped at 4: the core idea was wrong"); }
    let overall = communication == null ? knowledge : knowledge * 0.8 + communication * 0.2;
    if (knowledge <= 4) overall = Math.min(overall, knowledge + 1); // good delivery can't rescue weak content
    if (!String(answer).trim() || String(answer).trim().split(/\s+/).length < 3) { overall = 0; caps.push("no real answer given"); }
    return {
      type: t, overall: Math.round(overall), knowledge: round1(knowledge), communication: communication == null ? null : round1(communication),
      dims, comm, caps, well: list(j.well), missing: list(j.missing), incorrect, concepts: list(j.concepts), better: str(j.better, 2000), next: list(j.next),
    };
  }

  /** The evaluation as Markdown (starts with "**Score: N/10**", which history and session files read). */
  function evaluationMarkdown(e) {
    const sec = (h, items) => (items.length ? [`### ${h}`, ...items.map(x => `- ${x}`), ""] : []);
    const line = d => `- **${d.label} ${d.score ?? "–"}/10**${d.why ? `: ${d.why}` : ""}`;
    return [
      `**Score: ${e.overall}/10** · knowledge ${e.knowledge}/10${e.communication != null ? ` · communication ${e.communication}/10` : ""}`,
      ...(e.caps.length ? [`_${e.caps.join("; ")}_`] : []), "",
      "### How it was scored", ...e.dims.map(line), ...e.comm.map(line), "",
      ...sec("What worked", e.well), ...sec("What was missing", e.missing), ...sec("Incorrect", e.incorrect),
      ...sec("Concepts not mentioned", e.concepts),
      ...(e.better ? ["### Stronger answer", e.better, ""] : []), ...sec("Practise next", e.next),
    ].join("\n").trim();
  }

  const api = { RUBRICS, COMMUNICATION, SCORING_RULES, typeOf, evalPrompt, parseEvaluation, evaluationMarkdown };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else globalThis.Evaluate = api;
})();
