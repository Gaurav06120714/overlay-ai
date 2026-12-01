// Practice: a mock interview in the main window. The AI asks (your likely questions first, then its own),
// you answer by typing or out loud, and it scores the answer. The microphone is on only while 🎙 is red.
let practice = null;   // { started, file, queue: [questions], rounds: [{ question, answer, feedback, score }] }
let recorder = null;   // { stream, ctx } while answering out loud
let questionSeq = 0;   // a newer "next question" wins over one still being written

async function renderPractice() {
  await refreshInfo();
  $("speakQuestions").checked = S.speakQuestions;
  $("practiceMic").hidden = S.stt !== "local"; // voice answers use local whisper
}
$("speakQuestions").onchange = () => set({ speakQuestions: $("speakQuestions").checked });

$("practiceStart").onclick = async () => {
  await stopRecording();
  practice = { started: Date.now(), file: null, queue: prepQuestions(S.prep), rounds: [] };
  $("practiceRound").hidden = false;
  $("practiceStart").textContent = "Start over";
  $("practiceScore").textContent = "";
  nextQuestion();
};
$("practiceNext").onclick = () => practice && nextQuestion();

const lastRound = () => practice?.rounds[practice.rounds.length - 1];
/** An answer you moved on from without grading is still kept in the session. */
function keepAnswer() { const r = lastRound(); if (r && !r.feedback) r.answer = $("practiceAnswer").value.trim(); }

async function nextQuestion() {
  const my = ++questionSeq;
  await stopRecording();
  keepAnswer();
  savePractice();
  speechSynthesis.cancel();
  $("practiceNum").textContent = `Question ${practice.rounds.length + 1}`;
  $("practiceAnswer").value = ""; $("practiceFeedback").innerHTML = ""; $("practiceState").textContent = "";
  $("practiceGrade").disabled = true;
  let q = practice.queue.shift();
  if (!q) {
    $("practiceQuestion").innerHTML = `<span class="muted">The interviewer is thinking…</span>`;
    const r = await runTask({ kind: "question", asked: practice.rounds.map(x => x.question) }, t => { if (my === questionSeq) $("practiceQuestion").textContent = t; });
    if (my !== questionSeq || !practice) return;
    if (!r.ok) { $("practiceQuestion").innerHTML = `<span class="off">${esc(r.error || "Cancelled.")}</span>`; return; }
    q = r.text.split("\n").find(l => l.trim())?.replace(/^["“\s]+|["”\s]+$/g, "") || r.text;
  }
  practice.rounds.push({ question: q, answer: "", feedback: "", score: null });
  $("practiceQuestion").textContent = q;
  $("practiceGrade").disabled = false;
  if (S.speakQuestions) speak(q);
}

function speak(text) {
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.rate = 1.02;
  speechSynthesis.speak(u);
}

$("practiceGrade").onclick = async () => {
  const round = lastRound();
  if (!round) return;
  await stopRecording();
  speechSynthesis.cancel();
  round.answer = $("practiceAnswer").value.trim();
  $("practiceGrade").disabled = true; $("practiceState").textContent = "Grading your answer…";
  const r = await runTask({ kind: "feedback", question: round.question, answer: round.answer }, t => ($("practiceFeedback").innerHTML = renderMarkdown(t)));
  $("practiceGrade").disabled = false;
  if (!r.ok) { $("practiceState").textContent = r.error || ""; return; }
  round.feedback = r.text; round.score = feedbackScore(r.text);
  $("practiceState").textContent = r.by;
  $("practiceScore").textContent = averageText();
  await savePractice();
};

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
    ...practice.rounds.filter(r => r.answer || r.feedback).flatMap((r, i) => [`## ${i + 1}. ${r.question}`, "", `**Your answer:** ${r.answer || "_(none)_"}`, "", r.feedback, ""])]
    .join("\n");
  practice.file = await overlay.savePractice(md, practice.file);
}

$("practiceEnd").onclick = async () => {
  await stopRecording(true);
  speechSynthesis.cancel();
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
  node.port.onmessage = e => overlay.sttFrame("me", e.data);
  ctx.createMediaStreamSource(stream).connect(node);
  recorder = { stream, ctx };
  $("practiceMic").textContent = "■ done speaking"; $("practiceMic").classList.add("live");
  $("practiceState").textContent = "Listening… say your answer";
}

/** Turns the mic off and waits for the last words to be written down. stopWhisper also stops the speech engine. */
async function stopRecording(stopWhisper = false) {
  if (recorder) {
    recorder.stream.getTracks().forEach(t => t.stop());
    recorder.ctx.close();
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
