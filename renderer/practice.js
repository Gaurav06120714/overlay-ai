// Practice: a mock interview in the main window. The AI asks (your likely questions first, then its own),
// you answer by typing or out loud, and it scores the answer. The microphone is on only while 🎙 is red.
let practice = null;   // { started, file, queue: [questions], rounds: [{ question, answer, feedback, score }] }
let recorder = null;   // { stream, ctx } while answering out loud
let questionSeq = 0;   // a newer "next question" wins over one still being written

async function renderPractice() {
  await refreshInfo();
  $("speakQuestions").checked = S.speakQuestions;
  $("mode").value = S.mode;
  renderProgress();
}
$("speakQuestions").onchange = () => set({ speakQuestions: $("speakQuestions").checked });

/** Starts a run. `queue` is asked first: your likely questions, or the ones you scored lowest on. */
async function startPractice(queue) {
  await stopRecording();
  practice = { id: String(Date.now()), started: Date.now(), mode: S.mode, file: null, queue: [...queue], rounds: [] };
  $("practiceRound").hidden = false;
  $("practiceStart").textContent = "Start over";
  $("practiceScore").textContent = "";
  $("practiceRound").scrollIntoView({ block: "start", behavior: "smooth" });
  nextQuestion();
}
$("practiceStart").onclick = () => startPractice(prepQuestions(S.prep));

// ---------------- answer timer: from when the question has been asked until you press Get feedback ----------------
let tick = null;
const mmss = s => `${Math.floor(s / 60)}:${String(Math.round(s) % 60).padStart(2, "0")}`;
function startTimer(round) {
  clearInterval(tick);
  const show = () => {
    const s = Math.floor((Date.now() - round.shownAt) / 1000);
    $("practiceTimer").textContent = mmss(s);
    $("practiceTimer").classList.toggle("slow", s > 120); // most answers should fit in two minutes
  };
  show(); tick = setInterval(show, 1000);
}
function stopTimer() { clearInterval(tick); tick = null; }
$("practiceNext").onclick = () => practice && nextQuestion();

const lastRound = () => practice?.rounds[practice.rounds.length - 1];
/** An answer you moved on from without grading is still kept in the session. */
function keepAnswer() { const r = lastRound(); if (r && !r.feedback) r.answer = $("practiceAnswer").value.trim(); }

async function nextQuestion() {
  const my = ++questionSeq;
  await stopRecording();
  if (!practice || my !== questionSeq) return; // ended or moved on while the mic was being turned off
  keepAnswer();
  savePractice();
  speechSynthesis.cancel();
  $("practiceNum").textContent = `Question ${practice.rounds.length + 1}`;
  $("practiceAnswer").value = ""; $("practiceFeedback").innerHTML = ""; $("practiceState").textContent = "";
  $("practiceHintBox").hidden = true; $("practiceRetry").hidden = true; $("practiceDelivery").hidden = true;
  $("practiceGrade").disabled = true; $("practiceHint").disabled = true;
  let q = practice.queue.shift(), move = "new_topic";
  if (!q) {
    // Adaptive: a thin answer gets a probing follow-up, a strong one a harder follow-up (at most 2 in a row).
    const graded = lastRound()?.feedback ? lastRound() : null;
    const last = graded && { question: graded.question, answer: graded.answer, score: graded.score, missing: graded.eval?.missing || [] };
    $("practiceQuestion").innerHTML = `<span class="muted">The interviewer is thinking…</span>`;
    const r = await runTask({ kind: "question", asked: practice.rounds.map(x => x.question), last, followUps: practice.followUps || 0 }, t => { if (my === questionSeq) $("practiceQuestion").textContent = t; });
    if (my !== questionSeq || !practice) return;
    if (!r.ok) { $("practiceQuestion").innerHTML = `<span class="off">${esc(r.error || "Cancelled.")}</span>`; return; }
    q = r.text.split("\n").find(l => l.trim())?.replace(/^["“\s]+|["”\s]+$/g, "") || r.text;
    move = r.move || "new_topic";
  }
  practice.followUps = move === "new_topic" ? 0 : (practice.followUps || 0) + 1;
  if (move !== "new_topic") $("practiceNum").textContent += move === "deeper" ? " · going deeper" : " · follow-up";
  const round = { question: q, answer: "", feedback: "", score: null, shownAt: Date.now(), seconds: null };
  practice.rounds.push(round);
  $("practiceQuestion").textContent = q;
  $("practiceGrade").disabled = false; $("practiceHint").disabled = false;
  // When the question is read out loud, your time starts when the voice finishes (no clock jumping back to 0:00).
  if (S.speakQuestions) {
    stopTimer(); $("practiceTimer").textContent = "Reading…"; $("practiceTimer").classList.remove("slow");
    speak(q, () => { if (round.seconds == null && lastRound() === round) { if (!$("practiceAnswer").value && !recorder) round.shownAt = Date.now(); startTimer(round); } });
  } else startTimer(round);
}

function speak(text, onEnd) {
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.rate = 1.02;
  if (onEnd) u.onend = onEnd;
  speechSynthesis.speak(u);
}

$("practiceGrade").onclick = async () => {
  const round = lastRound();
  if (!round) return;
  if (round.seconds == null) { round.seconds = Math.round((Date.now() - round.shownAt) / 1000); stopTimer(); } // the time you took, not the grading
  $("practiceTimer").textContent = `✓ ${mmss(round.seconds)}`;
  await stopRecording();
  speechSynthesis.cancel();
  round.answer = $("practiceAnswer").value.trim();
  showDelivery(round);
  $("practiceGrade").disabled = true; $("practiceFeedback").innerHTML = "";
  // The shared evaluator (docs/evaluate.js): a rubric for this practice type, scored in parts, checked JSON back.
  const task = { kind: "feedback", question: round.question, answer: round.answer, delivery: deliveryText(round)?.line || "" };
  let r, ev = null, tries = 0;
  for (let attempt = 0; attempt < 2 && !ev; attempt++) {
    let got = 0;
    $("practiceState").textContent = attempt ? "Grading again…" : "Grading your answer against the rubric…";
    r = await runTask(task, t => { got += t.length; $("practiceState").textContent = `Grading your answer against the rubric… ${"·".repeat(Math.min(12, got >> 7))}`; });
    if (!r.ok || lastRound() !== round) break;
    tries++;
    try { ev = Evaluate.parseEvaluation(r.text, practice?.mode || S.mode, round.answer); } catch (e) { r = { ok: false, error: e.message }; }
  }
  if (tries) overlay.noteEval({ mode: practice?.mode || S.mode, ok: !!ev, count: tries, ...(ev ? { score: ev.overall, kind: ev.caps.length ? "capped" : "scored" } : {}) });
  $("practiceGrade").disabled = false;
  if (lastRound() !== round) return;
  if (!r.ok) { $("practiceState").textContent = r.cancelled ? "" : r.error || ""; return; }
  round.feedback = Evaluate.evaluationMarkdown(ev); round.score = ev.overall; round.eval = ev;
  $("practiceFeedback").innerHTML = renderMarkdown(round.feedback);
  $("practiceRetry").hidden = false;
  $("practiceState").textContent = `Answered in ${mmss(round.seconds)} · ${r.by}`;
  $("practiceScore").textContent = averageText();
  await savePractice();
  await recordRun();
};

/** For an answer said out loud: time, words, pace, filler words and long pauses, worked out on this Mac (no AI).
 *  Typed answers, or a mic that never heard speech, show nothing rather than made-up numbers. */
function deliveryText(round) {
  if (!round.answer || !round.clock?.seconds) return null;
  const d = answerDelivery(round.answer, round.clock);
  round.delivery = d; // kept with the round for the session file
  const parts = [`${mmss(d.seconds)} speaking`, `${d.words} words`, d.wpm != null && `${d.wpm} words a minute (${d.pace})`,
    d.fillers ? `at least ${d.fillers} filler word${d.fillers > 1 ? "s" : ""} (${d.topFillers.map(([w, n]) => `${w} ×${n}`).join(", ")})` : "no filler words heard",
    d.longPauses ? `${d.longPauses} long pause${d.longPauses > 1 ? "s" : ""} (3 s or more)` : "no long pauses"].filter(Boolean);
  return { line: parts.join(" · "), tips: d.tips };
}
function showDelivery(round) {
  const d = deliveryText(round), box = $("practiceDelivery");
  box.hidden = !d;
  if (d) box.innerHTML = `<b>🎙 How you said it</b> ${esc(d.line)}${d.tips.length ? `<br><span class="muted">Tip: ${esc(d.tips.join("; "))}.</span>` : ""}`;
}

// Stuck: what a strong answer covers and in what order, without writing it (the answer box keeps what you typed).
$("practiceHint").onclick = async () => {
  const round = lastRound();
  if (!round) return;
  $("practiceHint").disabled = true;
  const box = $("practiceHintBox");
  box.hidden = false; box.innerHTML = `<p class="muted">Thinking of a hint…</p>`;
  const r = await runTask({ kind: "hint", question: round.question }, t => { if (lastRound() === round) box.innerHTML = renderMarkdown(t); });
  $("practiceHint").disabled = false;
  if (lastRound() !== round) return;
  if (!r.ok) box.innerHTML = r.cancelled ? "" : `<p class="off">${esc(r.error)}</p>`;
  else round.hinted = true;
};

// Try the same question again after the feedback: a new round, so the better score counts on its own.
$("practiceRetry").onclick = () => {
  const round = lastRound();
  if (!practice || !round) return;
  practice.queue.unshift(round.question);
  nextQuestion();
};

// Your own questions, one per line (numbering and bullets are dropped).
$("ownStart").onclick = () => {
  const qs = $("ownQuestions").value.split("\n").map(l => l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim()).filter(l => l.length > 3);
  if (!qs.length) { $("ownState").textContent = "Add at least one question, one per line."; return; }
  $("ownState").textContent = `${qs.length} question${qs.length === 1 ? "" : "s"}, then the AI's own.`;
  startPractice(qs);
};

// Keyboard: ⌘↩ gets feedback, or the next question once the feedback is in; ⌘D turns the microphone on or off.
document.addEventListener("keydown", e => {
  if (page !== "practice" || !practice || !e.metaKey || e.shiftKey || e.altKey) return;
  if (e.key === "Enter") {
    e.preventDefault();
    const btn = lastRound()?.feedback ? $("practiceNext") : $("practiceGrade");
    if (!btn.disabled) btn.click();
  } else if (e.key.toLowerCase() === "d") { e.preventDefault(); $("practiceMic").click(); }
});

/** Saves this run's scores and times to the history behind "Your progress". */
async function recordRun() {
  if (!practice) return;
  await overlay.recordPractice({ id: practice.id, started: practice.started, mode: practice.mode,
    rounds: practice.rounds.filter(r => r.feedback).map(r => ({ question: r.question, score: r.score, seconds: r.seconds ?? 0,
      gaps: [...(r.eval?.incorrect || []), ...(r.eval?.missing || []), ...(r.eval?.concepts || [])].slice(0, 6), // for the coach
      ...(r.delivery?.wpm ? { words: r.delivery.words, wpm: r.delivery.wpm, fillers: r.delivery.fillers } : {}) })) });
  renderProgress();
}

// ---------------- your coach: a plan from your own results (the AI writes it; nothing made up) ----------------
async function renderCoach(busy = false, error = "") {
  const el = $("coach"), { coach, newResults, ready } = await overlay.coach();
  const btn = label => `<button id="coachWrite" class="${coach ? "" : "primary"}" ${busy || ready.score == null ? "disabled" : ""}>${busy ? "Writing your plan…" : label}</button>`;
  const err = error ? `<p class="off">${esc(error)}</p>` : "";
  if (!coach) {
    el.innerHTML = `<p class="muted">${ready.score == null ? esc(ready.next) : "A plan built from your graded answers, what the grader said you missed, how you speak and your mock interviews. Uses your AI model."}</p>${err}<div class="actions">${btn("Get my coaching plan")}</div>`;
  } else {
    el.innerHTML = `${coach.summary ? `<p>${esc(coach.summary)}</p>` : ""}
      <ol class="focus">${coach.focus.map(f => `<li><b>${esc(f.title)}</b>${f.evidence ? `<br><span class="muted">${esc(f.evidence)}</span>` : ""}<br>${esc(f.drill)}</li>`).join("")}</ol>
      ${coach.habit ? `<p>🎙 ${esc(coach.habit)}</p>` : ""}${err}
      <div class="actions"><button id="coachPractice" class="primary">Practise these ${coach.questions.length} questions</button>${btn(newResults ? `Update with ${newResults} new result${newResults > 1 ? "s" : ""}` : "Write it again")}
      <span class="muted">${new Date(coach.at).toLocaleDateString()} · ${esc(coach.by)}</span></div>`;
    $("coachPractice").onclick = () => startPractice(coach.questions);
  }
  const w = $("coachWrite");
  if (w) w.onclick = async () => {
    await renderCoach(true);
    const r = await overlay.writeCoach();
    renderCoach(false, r.ok ? "" : r.error);
  };
}

// ---------------- your progress: chart of run averages, weak spots, every answer ----------------
const MODE_NAME = { general: "General", coding: "Coding", behavioral: "Behavioral", system_design: "System design", hr: "HR round" };
/** Days in a row with at least one graded answer, up to today (or yesterday, so the streak holds until tonight). */
function streak(runs) {
  const key = t => new Date(t).toDateString();
  const days = new Set(runs.map(r => key(r.started)));
  const d = new Date();
  if (!days.has(key(d))) d.setDate(d.getDate() - 1);
  let n = 0;
  while (days.has(key(d))) { n++; d.setDate(d.getDate() - 1); }
  return n;
}
const mean = a => a.reduce((s, x) => s + x, 0) / a.length;

/** "4 answers", or from 6 answers on how the last 3 compare with the first 3 ("↑1.2"; scores run oldest → newest). */
function modeTrend(s) {
  const n = `${s.length} answer${s.length > 1 ? "s" : ""}`;
  if (s.length < 6) return n;
  const d = mean(s.slice(-3)) - mean(s.slice(0, 3));
  return `<span title="${n}: your last 3 against your first 3">${d >= 0 ? "↑" : "↓"} ${Math.abs(d).toFixed(1)}</span>`;
}
/** The readiness card: 0–100 with why, or (with too little data) no number and what to practise to get one. */
function readinessHtml(r) {
  const role = S.role ? "" : ` <span class="muted">Add your target role in Settings to weight this for your job.</span>`;
  if (r.score == null) return `<div class="ready"><div class="ready-score none">–</div><div><b>Interview readiness</b><p class="muted">${esc(r.next)}</p>${role}</div></div>`;
  return `<div class="ready"><div class="ready-score"><b>${r.score}</b><span>/100</span></div><div>
    <b>Interview readiness · ${esc(r.band)}</b> <span class="muted">· ${esc(r.profileLabel)} interview · ${r.confidence} confidence</span>
    <ul>${r.reasons.map(x => `<li>${esc(x)}</li>`).join("")}</ul><p>${esc(r.next)}${role}</p></div></div>`;
}
async function renderProgress() {
  const el = $("progress");
  renderCoach();
  const ready = readinessHtml(await overlay.readiness());
  const runs = (await overlay.practiceHistory()).map(r => ({ ...r, scored: r.rounds.filter(x => x.score != null) })).filter(r => r.scored.length).sort((a, b) => a.started - b.started);
  if (!runs.length) { el.innerHTML = `${ready}<p class="muted">Grade your first practice answer and your scores show up here: a chart over time, your weak spots and how long you take to answer.</p>`; return; }

  const answers = runs.flatMap(r => r.scored.map(x => ({ ...x, mode: r.mode, started: r.started })));
  const timed = answers.filter(x => x.seconds > 0);
  const avgs = runs.map(r => mean(r.scored.map(x => x.score)));
  const trend = runs.length >= 4 ? mean(avgs.slice(-3)) - mean(avgs.slice(0, 3)) : null;
  const stats = [
    [runs.length, `practice run${runs.length > 1 ? "s" : ""}`],
    [answers.length, `answer${answers.length > 1 ? "s" : ""} graded`],
    [`${mean(answers.map(x => x.score)).toFixed(1)}/10`, trend == null ? "average score" : `average · ${trend >= 0 ? "up" : "down"} ${Math.abs(trend).toFixed(1)} since your first runs`],
    [timed.length ? mmss(mean(timed.map(x => x.seconds))) : "–", "average answer time"],
    [`${streak(runs)} 🔥`, streak(runs) === 1 ? "day streak · practise tomorrow to keep it" : "day streak"],
  ];

  // Weak spots: the interview type you score lowest in, and the questions to try again.
  const byMode = Object.keys(MODE_NAME).map(m => ({ m, s: answers.filter(x => x.mode === m).map(x => x.score) })).filter(x => x.s.length);
  // Each question's latest score (answers run oldest → newest, so later ones overwrite): once you've improved
  // on a question it drops off; only 6/10 or less is worth asking again.
  const latest = [...new Map(answers.map(x => [x.question.toLowerCase(), x])).values()];
  const lowest = latest.filter(x => x.score <= 6).sort((a, b) => a.score - b.score).slice(0, 5);

  el.innerHTML = `${ready}
    <div class="stats">${stats.map(([v, l]) => `<div class="stat"><b>${esc(v)}</b><span>${esc(l)}</span></div>`).join("")}</div>
    <h3>Average score per practice run</h3>
    ${chart(runs.slice(-30), avgs.slice(-30))}
    <div class="weak">
      <div><h3>By interview type</h3><div class="bars">${byMode.map(x => `<div class="bar"><button class="link" data-mode="${x.m}" title="Practise ${MODE_NAME[x.m]} questions">${MODE_NAME[x.m]}</button><span class="track"><span class="fill" style="width:${mean(x.s) * 10}%"></span></span><span class="v">${mean(x.s).toFixed(1)}</span><span class="n">${modeTrend(x.s)}</span></div>`).join("")}</div>
        ${byMode.length > 1 ? `<p class="muted">Weakest: ${MODE_NAME[byMode.reduce((a, b) => (mean(b.s) < mean(a.s) ? b : a)).m]}. Click a type to practise it.</p>` : ""}</div>
      <div><h3>Worth another go</h3>${lowest.length ? `<ol class="lowq">${lowest.map(x => `<li>${esc(x.question)} <span class="s">· ${x.score}/10</span></li>`).join("")}</ol>
        <button id="retryLow">Practice these again</button>` : `<p class="muted">Every question's latest score is 7 or more. Nice.</p>`}</div>
    </div>
    <details><summary class="muted">All graded answers (${answers.length})</summary>
      <table class="alltable"><thead><tr><th>Date</th><th>Type</th><th>Question</th><th>Score</th><th>Time</th></tr></thead><tbody>
      ${answers.slice().reverse().map(x => `<tr><td>${new Date(x.started).toLocaleDateString()}</td><td>${MODE_NAME[x.mode] ?? "General"}</td><td>${esc(x.question)}</td><td class="n">${x.score}</td><td class="n">${x.seconds ? mmss(x.seconds) : "–"}</td></tr>`).join("")}
      </tbody></table></details>`;
  if (lowest.length) $("retryLow").onclick = () => startPractice(lowest.map(x => x.question));
  el.querySelectorAll("[data-mode]").forEach(b => (b.onclick = async () => { await set({ mode: b.dataset.mode }); $("mode").value = S.mode; startPractice([]); }));
  wireChart(runs.slice(-30), avgs.slice(-30));
}

/** One series (no legend needed): a 2px line with 8px dots on a 0–10 scale, recessive grid, hover tooltip. */
function chart(runs, avgs) {
  const W = 640, H = 190, l = 30, r = 12, t = 12, b = 26;
  const x = i => (runs.length === 1 ? (l + W - r) / 2 : l + (i * (W - l - r)) / (runs.length - 1));
  const y = v => t + ((10 - v) / 10) * (H - t - b);
  const grid = [0, 5, 10].map(v => `<line x1="${l}" x2="${W - r}" y1="${y(v)}" y2="${y(v)}" class="g"/><text class="ax" x="${l - 8}" y="${y(v) + 4}" text-anchor="end">${v}</text>`).join("");
  const pts = avgs.map((v, i) => `${x(i)},${y(v)}`).join(" ");
  const day = s => new Date(s).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  return `<div class="chart" id="chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Average practice score per run, from ${avgs[0].toFixed(1)} to ${avgs[avgs.length - 1].toFixed(1)} out of 10">
    ${grid}
    ${runs.length > 1 ? `<polyline class="ln" points="${pts}" fill="none" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>` : ""}
    ${avgs.map((v, i) => `<circle class="pt" cx="${x(i)}" cy="${y(v)}" r="4" stroke-width="2"/>`).join("")}
    ${avgs.map((v, i) => `<circle class="hit" data-i="${i}" cx="${x(i)}" cy="${y(v)}" r="14" fill="transparent"/>`).join("")}
    <text class="ax" x="${l}" y="${H - 6}">${day(runs[0].started)}</text>
    ${runs.length > 1 ? `<text class="ax" x="${W - r}" y="${H - 6}" text-anchor="end">${day(runs[runs.length - 1].started)}</text>` : ""}
  </svg><div class="tip" hidden></div></div>`;
}
function wireChart(runs, avgs) {
  const box = $("chart"), tip = box.querySelector(".tip"), svg = box.querySelector("svg");
  box.querySelectorAll(".hit").forEach(c => {
    c.addEventListener("mouseenter", () => {
      const i = +c.dataset.i, run = runs[i], sr = svg.getBoundingClientRect(), k = sr.width / 640;
      tip.innerHTML = `<b>${avgs[i].toFixed(1)}/10</b> · ${run.scored.length} answer${run.scored.length > 1 ? "s" : ""} · ${MODE_NAME[run.mode] ?? "General"}<br><span class="muted">${new Date(run.started).toLocaleString()}</span>`;
      tip.style.left = `${c.cx.baseVal.value * k}px`; tip.style.top = `${c.cy.baseVal.value * k}px`; tip.hidden = false;
    });
    c.addEventListener("mouseleave", () => (tip.hidden = true));
  });
}

function averageText() {
  const s = (practice?.rounds ?? []).map(r => r.score).filter(x => x != null);
  return s.length ? `Average ${(s.reduce((a, b) => a + b, 0) / s.length).toFixed(1)}/10 over ${s.length} answer${s.length > 1 ? "s" : ""}` : "";
}

/** Writes the run to Sessions (once something has been answered). One save at a time, so a new run gets one file. */
let saving = Promise.resolve();
const savePractice = () => (saving = saving.then(writePractice, writePractice));
async function writePractice() {
  if (!practice?.rounds.some(r => r.answer || r.feedback)) return;
  const who = [S.name, S.role && `for ${S.role}`, S.company && `at ${S.company}`].filter(Boolean).join(" ");
  const md = [`# Practice ${new Date(practice.started).toLocaleString()}`, who && `_${who}_`, averageText() && `**${averageText()}**`, "",
    ...practice.rounds.filter(r => r.answer || r.feedback).flatMap((r, i) => [`## ${i + 1}. ${r.question}`, "", `**Your answer:** ${r.answer || "_(none)_"}`, "", ...(deliveryText(r) ? [`_🎙 ${deliveryText(r).line}_`, ""] : []), r.feedback, ""])]
    .join("\n");
  practice.file = await overlay.savePractice(md, practice.file);
}

$("practiceEnd").onclick = async () => {
  await stopRecording(true);
  speechSynthesis.cancel();
  stopTimer();
  questionSeq++;
  keepAnswer();
  await savePractice();
  const file = practice?.file;
  practice = null;
  $("practiceRound").hidden = true;
  $("practiceStart").textContent = "Start practice";
  if (file) { go("sessions"); renderSessions(file); }
};

// ---------------- answering out loud ----------------
async function startRecording() {
  $("practiceState").textContent = "Starting the microphone…";
  const r = await overlay.startLocalStt();
  if (!r.ok) { $("practiceState").textContent = r.error; return; }
  speechSynthesis.cancel();
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  const ctx = new AudioContext({ sampleRate: 16000 }); // whisper wants 16 kHz; Chromium resamples properly
  await ctx.audioWorklet.addModule("pcm-worklet.js");
  const node = new AudioWorkletNode(ctx, "pcm-framer");
  const round = lastRound();
  const clock = round ? (round.clock ||= new VoiceClock()) : null; // speaking time and long pauses, from loudness
  node.port.onmessage = e => { clock?.hear(frameRms(new Int16Array(e.data))); overlay.sttFrame("me", e.data); };
  ctx.createMediaStreamSource(stream).connect(node);
  recorder = { stream, ctx, clock };
  $("practiceMic").textContent = "■ done speaking"; $("practiceMic").classList.add("live");
  $("practiceState").textContent = "Listening… say your answer";
}

/** Turns the mic off and waits for the last words to be written down. stopWhisper also stops the speech engine. */
async function stopRecording(stopWhisper = false) {
  if (recorder) {
    recorder.stream.getTracks().forEach(t => t.stop());
    recorder.ctx.close();
    recorder.clock?.stop();
    recorder = null;
    $("practiceMic").textContent = "🎙 answer out loud"; $("practiceMic").classList.remove("live");
    $("practiceState").textContent = "Writing down your answer…";
    await overlay.flushStt();
    $("practiceState").textContent = "";
  }
  if (stopWhisper) overlay.stopLocalStt();
}

$("practiceMic").onclick = () => (recorder ? stopRecording() : startRecording().catch(e => ($("practiceState").textContent = `Microphone: ${e.message}`)));
overlay.on("stt:text", (who, text) => { if (who === "me" && practice) $("practiceAnswer").value = `${$("practiceAnswer").value} ${text}`.trim(); });
// The window hidden (an interview started, or closed to the menu bar): the mic goes off.
document.addEventListener("visibilitychange", () => { if (document.hidden) stopRecording(); });
