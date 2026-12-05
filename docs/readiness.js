/* Interview readiness, 0–100, from real graded answers. One engine for the app (main process) and the website.
   Each area (an interview type, plus full mock interviews) is scored from its recent results, weighted by how much
   it matters for the target role, and by how much evidence there is. Too little evidence → no score, and what to do. */
(function (root) {
  const AREAS = {
    general: "Technical questions", coding: "Coding", behavioral: "Behavioral",
    system_design: "System design", hr: "HR round", mock: "Full mock interviews",
  };
  // How much each area counts for a kind of role. Each row sums to 1.
  const PROFILES = {
    software: { label: "software engineering", w: { coding: 0.3, general: 0.25, behavioral: 0.15, system_design: 0.1, hr: 0.05, mock: 0.15 } },
    senior: { label: "senior engineering", w: { coding: 0.25, general: 0.15, behavioral: 0.15, system_design: 0.25, hr: 0.05, mock: 0.15 } },
    other: { label: "non-technical", w: { coding: 0, general: 0.25, behavioral: 0.3, system_design: 0, hr: 0.2, mock: 0.25 } },
  };
  const TECH = /engineer|develop|\bsde\b|\bswe\b|programm|backend|back-end|frontend|front-end|full.?stack|devops|\bsre\b|software|data scien|machine learning|\bml\b|\bai\b|android|\bios\b|security|cloud|embedded/i;
  const SENIOR = /senior|\bsr\.?\b|staff|lead|principal|architect|manager|head of/i;
  const FULL = { practice: 5, mock: 2 }; // answers (or mock interviews) per area before it counts fully
  const RECENT = { practice: 10, mock: 3 };
  const MIN_ANSWERS = 5, MIN_COVERAGE = 0.35;

  function profileOf(role) {
    const r = String(role || "");
    if (!r.trim() || TECH.test(r)) return SENIOR.test(r) && TECH.test(r) ? "senior" : "software";
    return "other";
  }

  /** Mean of the most recent results, newer ones counting more (oldest → newest in, 0–100 out). */
  function recentMean(scores, n) {
    const s = scores.slice(-n);
    let sum = 0, wsum = 0;
    s.forEach((v, i) => { sum += v * (i + 1); wsum += i + 1; });
    return sum / wsum;
  }

  /**
   * answers: graded practice answers [{ mode, score 0–10, started }]; mocks: reviewed mock interviews [{ score 0–100, at }].
   * Returns { score|null, band, confidence, coverage, profile, areas[], reasons[], next }.
   */
  function readiness({ answers = [], mocks = [], role = "" } = {}) {
    const profile = profileOf(role);
    const w = PROFILES[profile].w;
    const byArea = { mock: mocks.filter(m => Number.isFinite(m.score)).sort((a, b) => a.at - b.at).map(m => m.score) };
    for (const a of answers.filter(a => Number.isFinite(a.score)).sort((a, b) => a.started - b.started)) {
      const k = AREAS[a.mode] && a.mode !== "mock" ? a.mode : "general";
      (byArea[k] ||= []).push(a.score * 10);
    }
    const areas = Object.keys(AREAS).filter(k => w[k] > 0).map(k => {
      const s = byArea[k] || [], kind = k === "mock" ? "mock" : "practice";
      return { key: k, label: AREAS[k], weight: w[k], n: s.length,
        evidence: Math.min(1, s.length / FULL[kind]), skill: s.length ? Math.round(recentMean(s, RECENT[kind])) : null };
    });
    const coverage = areas.reduce((t, a) => t + a.weight * a.evidence, 0);
    const tested = areas.filter(a => a.n);
    const untested = areas.filter(a => !a.n && a.weight >= 0.1).sort((a, b) => b.weight - a.weight);
    const graded = answers.filter(a => Number.isFinite(a.score)).length + byArea.mock.length * MIN_ANSWERS;
    const pct = x => `${Math.round(x * 100)}%`;
    const base = { profile, profileLabel: PROFILES[profile].label, coverage: Math.round(coverage * 100) / 100, areas };

    if (graded < MIN_ANSWERS || coverage < MIN_COVERAGE) {
      const need = Math.max(0, MIN_ANSWERS - graded);
      const where = untested.slice(0, 2).map(a => a.label).join(" and ");
      return { ...base, score: null, band: null, confidence: null, reasons: [],
        next: need ? `Grade ${need} more answer${need > 1 ? "s" : ""}${where ? `, ideally in ${where}` : ""}, to see your readiness.`
          : `Practise ${where || "more interview types"} to see your readiness: so far your answers cover ${pct(coverage)} of what a ${PROFILES[profile].label} interview tests.` };
    }

    const score = Math.round(tested.reduce((t, a) => t + a.weight * a.evidence * a.skill, 0) / tested.reduce((t, a) => t + a.weight * a.evidence, 0));
    const band = score >= 75 ? "Interview-ready" : score >= 60 ? "Getting close" : score >= 40 ? "Needs work" : "Early days";
    const confidence = coverage >= 0.75 ? "high" : coverage >= 0.5 ? "medium" : "low";
    const ranked = tested.slice().sort((a, b) => b.skill - a.skill);
    const reasons = [];
    if (ranked.length > 1) reasons.push(`Strongest: ${ranked[0].label} (${ranked[0].skill}).`);
    reasons.push(`${ranked.length > 1 ? "Weakest" : "Based on"}: ${ranked[ranked.length - 1].label} (${ranked[ranked.length - 1].skill}), ${pct(ranked[ranked.length - 1].weight)} of a ${PROFILES[profile].label} interview.`);
    for (const a of untested.slice(0, 2)) reasons.push(`Not practised yet: ${a.label} (${pct(a.weight)} of the interview), so it isn't in the score.`);
    const thin = tested.filter(a => a.evidence < 1).map(a => `${a.label} (${a.n})`);
    if (thin.length) reasons.push(`Few results yet in ${thin.length > 1 ? `${thin.slice(0, -1).join(", ")} and ${thin[thin.length - 1]}` : thin[0]}, so ${thin.length > 1 ? "they count" : "it counts"} less for now.`);
    const focus = untested[0] || ranked[ranked.length - 1];
    return { ...base, score, band, confidence, reasons,
      next: untested[0] ? `Practise ${focus.label} next: it's ${pct(focus.weight)} of the interview and untested.` : `Practise ${focus.label} next: it's your lowest area.` };
  }

  const api = { AREAS, PROFILES, profileOf, readiness };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.Readiness = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
