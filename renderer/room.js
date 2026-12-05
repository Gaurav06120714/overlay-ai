// The full-screen mock interview. The AI interviewer speaks (Kokoro, on this Mac), then listens: your words are
// transcribed by local whisper, and a 2-second pause (or Space) ends your answer. `overlay` is preload.ts's API.
const $ = id => document.getElementById(id);
const STAGES = { opening: "Introduction", resume: "Your experience", role: "Role questions", behavioral: "Behavioral", their_questions: "Your questions", closing: "Wrapping up" };
const SPEECH_RMS = 500;          // same threshold as the transcriber's phrase splitter (electron/chunker.ts)
const END_PAUSE = 2000;          // ms of quiet after you've spoken that ends your answer
const SHORT_PAUSE = 4000;        // …when you've said fewer than 4 words (still thinking)
const NO_ANSWER = 30000;         // nothing said for this long: hand back to the interviewer
const MAX_ANSWER = 4 * 60000;

let cfg = null, turns = [], started = 0, leftRoom = 0;
let phase = "prep";              // prep | ready | thinking | speaking | listening | done
let collecting = false;          // transcribed text belongs to the current answer
let answer = "", heardMs = 0, quietMs = 0, listenStart = 0, firstHeard = 0, lastHeard = 0;
let mic = null;
const ctx = new AudioContext();
let playing = Promise.resolve(), lastTurn = [], caption = "";

// ---------------- start-up ----------------
(async () => {
  cfg = await overlay.roomConfig();
  const initial = cfg.interviewer[0];
  for (const id of ["prepAvatar", "readyAvatar", "avatar"]) { $(id).textContent = initial; $(id).classList.toggle("male", cfg.voice === "male"); }
  setSpeaker(cfg.panel ? cfg.panel.hr : cfg.interviewer);
  $("job").textContent = [cfg.role && `· ${cfg.role}`, cfg.company && `at ${cfg.company}`].filter(Boolean).join(" ");
  $("prepTitle").textContent = `Getting ${cfg.interviewer} ready…`;
  $("readyTitle").textContent = `${cfg.interviewer} ${cfg.panel ? "are" : "is"} ready when you are.`;
  prepare();
})();

async function prepare() {
  $("prepActions").hidden = true;
  $("prepText").textContent = "Loading the voice and starting the microphone.";
  const r = await overlay.roomPrepare();
  if (r.ok) {
    try { await startMic(); } catch (e) { return prepFailed(`The microphone didn't start: ${e.message}. Allow it in System Settings → Privacy & Security → Microphone.`); }
    phase = "ready"; show("ready"); $("startBtn").focus();
  } else prepFailed(r.error);
}
function prepFailed(msg) {
  $("prepTitle").textContent = "Couldn't get ready";
  $("prepText").textContent = msg;
  $("prepProgress").hidden = true;
  $("prepActions").hidden = false;
}
$("prepRetry").onclick = () => { $("prepTitle").textContent = `Getting ${cfg.interviewer} ready…`; prepare(); };
$("prepBack").onclick = () => overlay.endInterview();
overlay.on("room:progress", f => { $("prepProgress").hidden = false; $("prepText").textContent = `Downloading the voice (once): ${Math.round(f * 100)}%`; $("prepProgress").firstElementChild.style.width = `${Math.round(f * 100)}%`; });

/** On a panel the HR interviewer and the engineer take turns: the card shows whoever is speaking. */
function setSpeaker(name) {
  $("avatar").textContent = name[0];
  $("avatar").classList.toggle("male", cfg.panel ? name === cfg.panel.tech : cfg.voice === "male");
  $("interviewerName").textContent = name;
  $("interviewerRole").textContent = !cfg.panel ? "· Interviewer" : name === cfg.panel.tech ? "· Engineer" : "· HR";
}

function show(id) { for (const s of ["prep", "ready", "live", "done"]) $(s).hidden = s !== id; }

$("startBtn").onclick = async () => {
  await ctx.resume();
  started = Date.now();
  show("live");
  clock = setInterval(tick, 1000); tick();
  interviewerTurn();
};

// ---------------- the clock ----------------
let clock = null; // stopped when the interview ends
const mmss = ms => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
function tick() {
  const used = Date.now() - started, total = cfg.minutes * 60000;
  $("timer").textContent = `${mmss(used)} / ${mmss(total)}`;
  $("timer").classList.toggle("late", total - used < 2 * 60000);
}

// ---------------- the interviewer's turn ----------------
async function interviewerTurn() {
  phase = "thinking";
  setButtons();
  lastTurn = []; caption = "";
  $("caption").classList.add("thinking");
  $("caption").textContent = cfg.panel ? "The panel is thinking…" : `${cfg.interviewer} is thinking…`;
  $("status").textContent = "";
  $("err").textContent = ""; $("retryBtn").hidden = true;
  const r = await overlay.roomTurn({ turns, elapsedMin: (Date.now() - started) / 60000 });
  if (r.cancelled) return;
  if (!r.ok) {
    $("caption").textContent = "";
    $("err").textContent = `The interviewer couldn't answer: ${r.error}`;
    $("retryBtn").hidden = false;
    return;
  }
  if (r.stage) { $("stage").hidden = false; $("stage").textContent = STAGES[r.stage] ?? ""; }
  turns.push({ who: "interviewer", text: r.text, by: r.speaker, move: r.move }); // the move caps follow-ups on one topic
  await playing; // every sentence has been queued by now; wait for the voice to finish
  if (r.stage === "closing") return finish();
  listen();
}
$("retryBtn").onclick = () => interviewerTurn();

overlay.on("room:say", (text, audio, speaker) => {
  lastTurn.push({ text, audio, speaker });
  playing = playing.then(() => say(text, audio, speaker));
});

/** Plays one sentence (Kokoro audio, or the system voice if that failed) and adds it to the caption. */
function say(text, audio, speaker) {
  phase = "speaking"; setButtons();
  if (speaker && speaker !== $("interviewerName").textContent) { setSpeaker(speaker); caption = ""; }
  if ($("caption").classList.contains("thinking")) { $("caption").classList.remove("thinking"); caption = ""; }
  caption = `${caption} ${text}`.trim();
  $("caption").textContent = caption;
  $("avatar").classList.add("speaking");
  const done = () => $("avatar").classList.remove("speaking");
  return new Promise(resolve => {
    const end = () => { done(); resolve(); };
    if (audio && audio.length) {
      const buf = ctx.createBuffer(1, audio.length, 24000);
      buf.copyToChannel(audio instanceof Float32Array ? audio : new Float32Array(audio), 0);
      const src = ctx.createBufferSource();
      src.buffer = buf; src.connect(ctx.destination); src.onended = end; src.start();
    } else {
      const u = new SpeechSynthesisUtterance(text);
      u.onend = end; u.onerror = end;
      speechSynthesis.speak(u);
    }
  });
}

$("repeatBtn").onclick = async () => {
  if (phase !== "listening" || !lastTurn.length) return;
  phase = "speaking"; setButtons();
  caption = "";
  for (const s of lastTurn) await say(s.text, s.audio, s.speaker);
  phase = "listening"; setButtons();
  quietMs = 0; listenStart = Date.now();
};

// ---------------- your turn ----------------
function listen() {
  phase = "listening"; collecting = true;
  answer = ""; heardMs = 0; quietMs = 0; listenStart = Date.now(); firstHeard = lastHeard = 0;
  $("answer").textContent = "";
  $("status").textContent = "Your turn. Pause for 2 seconds or press Space when you're done.";
  setButtons();
}

overlay.on("stt:text", (who, text) => {
  if (who !== "me" || !collecting) return;
  answer = `${answer} ${text}`.trim();
  $("answer").textContent = answer;
  $("answer").scrollTop = $("answer").scrollHeight;
});

async function startMic() {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  const mctx = new AudioContext({ sampleRate: 16000 });
  await mctx.audioWorklet.addModule("pcm-worklet.js");
  const node = new AudioWorkletNode(mctx, "pcm-framer");
  node.port.onmessage = e => onFrame(e.data);
  mctx.createMediaStreamSource(stream).connect(node);
  mic = { stream, ctx: mctx };
}

/** 100 ms of 16 kHz audio. Sent to whisper only while it's your turn (so the interviewer's voice isn't transcribed). */
function onFrame(buf) {
  const pcm = new Int16Array(buf);
  let sum = 0;
  for (let i = 0; i < pcm.length; i++) sum += pcm[i] * pcm[i];
  const rms = Math.sqrt(sum / (pcm.length || 1));
  meter(phase === "listening" ? rms : 0);
  if (phase !== "listening") return;
  overlay.sttFrame("me", buf);
  if (rms >= SPEECH_RMS) { heardMs += 100; quietMs = 0; lastHeard = Date.now(); firstHeard ||= lastHeard; } else quietMs += 100;
  const words = answer.split(/\s+/).filter(Boolean).length;
  const waited = Date.now() - listenStart;
  if ((heardMs >= 500 && quietMs >= (words < 4 ? SHORT_PAUSE : END_PAUSE)) || (!heardMs && waited > NO_ANSWER) || waited > MAX_ANSWER) finishAnswer();
}
function meter(rms) {
  const lit = rms < SPEECH_RMS / 2 ? 0 : Math.min(5, Math.ceil(Math.log2(rms / (SPEECH_RMS / 2)) + 1));
  document.querySelectorAll(".meter i").forEach((b, i) => b.classList.toggle("on", i < lit));
}

async function finishAnswer() {
  if (phase !== "listening") return;
  phase = "thinking"; setButtons();
  $("status").textContent = "";
  await overlay.flushStt(); // the last words you said
  collecting = false;
  // Speaking time, first sound to last (for words per minute in the review).
  turns.push({ who: "candidate", text: answer.trim(), sec: firstHeard ? Math.round((lastHeard - firstHeard) / 100 + 3) / 10 : 0 });
  save();
  interviewerTurn();
}

document.addEventListener("keydown", e => {
  if (e.code === "Escape" && !$("modal").hidden) { $("modal").hidden = true; return; }
  if (e.code === "Space" && phase === "listening" && $("modal").hidden) { e.preventDefault(); finishAnswer(); }
});
$("doneBtn").onclick = () => finishAnswer();

function setButtons() {
  $("doneBtn").disabled = phase !== "listening";
  $("repeatBtn").disabled = phase !== "listening" || !lastTurn.length;
}

// ---------------- saving: a session like any other, so Sessions shows the summary card and the AI recap ----------------
function markdown() {
  const who = [cfg.name, cfg.role && `for ${cfg.role}`, cfg.company && `at ${cfg.company}`].filter(Boolean).join(" ");
  const facts = [who, `${cfg.minutes} min`, `${cfg.difficulty[0].toUpperCase()}${cfg.difficulty.slice(1)}`, `${cfg.panel ? "interviewers" : "interviewer"} ${cfg.interviewer}`].filter(Boolean).join(" · ");
  return [`# Mock interview ${new Date(started).toLocaleString()}`, `_${facts}_`,
    leftRoom ? `\n**Left the interview window ${leftRoom} time${leftRoom === 1 ? "" : "s"}.**` : "", "", "## Transcript", "",
    ...turns.map(t => `- **${t.who === "candidate" ? "You" : cfg.panel ? `Them (${t.by})` : "Them"}:** ${t.text || "_(no answer)_"}`), "", "## Answers", "",
    ...pairs().flatMap((p, i) => [`### ${i + 1}. ${p.q}`, "", `**Your answer:** ${p.a || "_(no answer)_"}`, ""])].join("\n");
}
/** Each question with the answer that followed it. */
function pairs() {
  const out = [];
  turns.forEach((t, i) => { if (t.who === "interviewer" && turns[i + 1]?.who === "candidate") out.push({ q: t.text, by: t.by || cfg.interviewer, a: turns[i + 1].text, sec: turns[i + 1].sec || 0 }); });
  return out;
}
/** The data the review is written from (saved next to the session). */
const meta = () => ({ minutes: cfg.minutes, difficulty: cfg.difficulty, voice: cfg.voice, leftRoom, elapsedSec: Math.round((Date.now() - started) / 1000), answers: pairs() });
const save = () => { if (turns.some(t => t.who === "candidate")) overlay.roomSave(markdown(), meta()); };

// ---------------- finishing and leaving ----------------
function finish() {
  phase = "done"; setButtons();
  clearInterval(clock);
  save();
  const answered = turns.filter(t => t.who === "candidate" && t.text).length;
  $("doneText").textContent = `${mmss(Date.now() - started)} · ${answered} answer${answered === 1 ? "" : "s"}. Your review is ready in Overlay.`;
  show("done");
  $("reviewBtn").focus();
}
$("reviewBtn").onclick = () => leave();

async function leave() {
  collecting = false; phase = "done";
  mic?.stream.getTracks().forEach(t => t.stop());
  speechSynthesis.cancel();
  if (turns.length) save();
  overlay.endInterview();
}
$("leaveBtn").onclick = () => { $("modal").hidden = false; $("stayBtn").focus(); };
$("stayBtn").onclick = () => ($("modal").hidden = true);
$("leaveConfirm").onclick = () => leave();
overlay.on("request-end", () => { $("modal").hidden = false; $("stayBtn").focus(); });
overlay.on("left-room", () => {
  if (!started || phase === "done") return; // only time in the interview counts
  leftRoom++;
  $("away").hidden = false;
  $("away").textContent = `Left the window ${leftRoom}×`;
});
