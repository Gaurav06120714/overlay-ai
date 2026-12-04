<p align="center">
  <img src="assets/icon.png" width="128" alt="Overlay icon">
</p>

<h1 align="center">Overlay</h1>

<p align="center"><b>Rehearse the interview out loud, with an AI interviewer who talks back.</b></p>

<p align="center">
  <a href="https://github.com/Gaurav06120714/overlay-ai/releases/latest/download/Overlay.dmg"><b>⬇ Download for Mac (Apple Silicon)</b></a>
  &nbsp;·&nbsp; free to use &nbsp;·&nbsp; runs offline with Ollama
  <br><a href="https://overlayai.dev">overlayai.dev</a>
</p>

---

Overlay is a free Mac app for interview practice:

1. **Paste the job description** and add your resume, then pick the length (15, 30 or 45 minutes), the
   interviewer (Friendly, Normal or Tough) and who asks: Maya, Daniel, or a panel where Maya (HR) and
   Daniel (an engineer) take turns.
2. **Start the mock interview.** It opens full screen, with the Dock, menu bar and ⌘Tab off until it ends.
   The interviewer speaks each question in a natural voice that runs on your Mac, with captions, and moves
   through the stages of a real interview: introduction, your experience, the role, behavioral questions and
   your questions for them, with follow-ups on what you said. You answer out loud; a 2-second pause or
   **Space** ends your answer.
3. **See how it went.** The session is saved with the transcript and every answer, and the review writes
   itself: a score out of 100 and hire or no hire; for every answer what went well, what was missing and a
   stronger answer built only from your resume; your pace and filler words; and a 7-day plan with
   checkboxes. One click retakes your weakest questions as a practice run.

It also has **Practice** (one question at a time, scored out of 10) and **Likely questions** (the ten
questions you're most likely to get, with talking points from your resume). Everything runs **free and
offline** with [Ollama](https://ollama.com), [whisper.cpp](https://github.com/ggml-org/whisper.cpp) and
[Kokoro](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX); signing in gives you free cloud AI with
no setup, and Gemini, Groq, OpenRouter, ChatGPT (OpenAI API) and Claude keys are optional.

| Main window | Mock interview |
|---|---|
| ![Main window](docs/screenshots/1-main-window.png) | ![Mock interview](docs/screenshots/3-mock-interview.png) |
| ![AI models](docs/screenshots/2-models.png) | ![Session with AI recap](docs/screenshots/5-session-recap.png) |

- **macOS 13+, Apple Silicon** (M1 or newer). Intel Macs: build from source.
- Electron 45 + TypeScript.

Version 1.9.0 retired the answer popup, auto-answer, screenshots, shortcuts and the browser extension.
See [CHANGELOG.md](CHANGELOG.md).

---

## Install

**One command** (downloads the latest release into `/Applications` and opens it):

```bash
curl -fsSL https://raw.githubusercontent.com/Gaurav06120714/overlay-ai/main/install.sh | bash
```

**Or download the app:** [Overlay.dmg](https://github.com/Gaurav06120714/overlay-ai/releases/latest/download/Overlay.dmg),
open it, drag **Overlay** onto **Applications**.

Overlay isn't notarized by Apple (that needs a paid developer account), so the first time you open a
downloaded copy macOS says it *can't verify* the app. Allow it once: **System Settings → Privacy &
Security**, scroll down, **Open Anyway**. The one-command install skips this.

---

## Pages

- **Interview**: the job description, your name, role, company and resume (PDF, Word, RTF, ODT, HTML or
  text, read on your Mac), the interview options, **▶ Hear the voice** (downloads the 161 MB voice model
  once), the **Ready?** checklist and **Start mock interview**. **Predict my questions** writes your likely
  questions.
- **Practice**: one question at a time, read out loud. Answer by typing or speaking, then get a score out of
  10, what worked, what to improve and a stronger answer. Progress is charted over time.
- **AI models**: Overlay cloud (free when signed in), Ollama (with a built-in manager to install, download
  and delete models), Gemini, Groq, OpenRouter, ChatGPT or Claude.
- **Listening**: local whisper (one-click install and a 148 MB speech model) and the microphone permission.
- **Sessions**: every mock interview and practice run, with the summary card, AI recap and PDF export.
- **General**: account, sync to overlayai.dev, updates, usage stats and the menu bar icon.

## How the mock interview works

- The interviewer's turn is written by your chosen AI from the job description, your resume, the interview so
  far, the time left and the current stage. Each sentence is spoken by Kokoro as soon as it's written.
- Your microphone is transcribed by local whisper **only while it's your turn**, so the interviewer's voice is
  never transcribed. Stay silent for 30 seconds and the interviewer checks in.
- Closing the window or pressing **Leave** asks first; leaving the window during the interview is noted in the
  session. The session is saved after every answer.
- Set `OVERLAY_NO_KIOSK=1` to run the room as a normal window while developing.

---

## Privacy: where your data goes

| Setup | What leaves your Mac |
|---|---|
| Ollama + local whisper | **Nothing.** Your voice, the interviewer's voice, the transcript, resume and answers stay on your Mac. The only request is the update check, which asks GitHub for the latest version number (turn it off in General). |
| Cloud API (Overlay cloud, Gemini, Groq, OpenRouter, ChatGPT) or Claude | For each interviewer turn: the interview so far as text, your name, role, company, resume and job description. Audio never leaves your Mac. |
| Signed in to overlayai.dev | Practice results (question, score, time) and, per interview, its date, company, number of questions, AI recap and review summary (score, verdict, pace, filler count, week plan and its ticks), shown at overlayai.dev/interviews. Off switch in General. |

Sessions are in `~/Documents/Overlay Sessions/`. Settings are in `~/Library/Application Support/Overlay/`;
`keys.bin` there is Keychain-encrypted, and the voice model is in its `voice` folder.

---

## Troubleshooting

| Problem | Fix |
|---|---|
| "macOS can't verify Overlay" | System Settings → Privacy & Security → **Open Anyway**, or install with the one-line command. |
| Start mock interview is greyed out | Listening isn't set up: Listening → **Install**, then download the speech model. |
| "Ollama isn't running" | AI models → **Start Ollama** (or open the Ollama app). |
| The interviewer hears itself | Wear headphones, or turn the volume down. |
| My answer ends too early | Keep talking, or press **Space** yourself when you're done; short answers wait 4 seconds. |
| Resume shows "No text found" | It's a scanned image PDF. Paste the text into the box instead. |

---

## Build from source

For your own personal use only (see [License](#license)). Needs Node.js 20+.

```bash
git clone https://github.com/Gaurav06120714/overlay-ai.git
cd overlay-ai
npm install
npm start          # run from source
npm run dmg        # → release/Overlay.dmg and release/Overlay.app (ad-hoc signed)
npm test           # unit tests, plus live tests when Ollama and whisper are installed
```

`scripts/build-mac.sh` packages with electron-builder (only the Apple silicon voice runtime is included),
copies the app to a temp folder without extended attributes, signs it, and wraps it in a DMG with `hdiutil`.

## Project layout

```
electron/
  main.ts       main window, mock interview room (kiosk), menu bar, permissions, sessions, IPC
  ai.ts         providers, prompts (interviewer, recap, likely questions, practice), Ollama manager
  voice.ts      Kokoro text-to-speech on the Mac, sentence splitting for streamed speech
  stt.ts        whisper-server process, phrase queues, speech-model download
  chunker.ts    audio → phrases at pauses; WAV encoding; transcript cleanup
  resume.ts     PDF / Word / RTF / text → plain text
  settings.ts   settings.json, migration, Keychain-encrypted keys
  account.ts, bridge.ts, sync.ts   Google sign-in and sync with overlayai.dev
  update.ts     update check, DMG download and install
renderer/
  home.*        the main window       room.*        the mock interview
  practice.js   the Practice page     markdown.js   safe Markdown renderer
test/           unit and live tests
docs/           the website, screenshots
```

## License

**Copyright © 2026 Gaurav. All rights reserved.** See [LICENSE](LICENSE).

The source is public so you can read it, report issues and download the official app. You may use the official
Overlay app for free, and build it on your own computer for personal use, but you may not copy, modify,
republish or redistribute the code, the website or the assets without written permission.
