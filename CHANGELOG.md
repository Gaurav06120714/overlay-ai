# Changelog

## 1.2.1 (2026-11-29)

Fixes found by a full feature test with a real resume and real speech:

- **Transcripts were garbled.** Audio was converted to 16 kHz by dropping samples, which distorted speech
  ("hash map" → "hash of macadiers"). The popup now captures at 16 kHz and lets Chromium resample properly;
  transcripts are word-perfect.
- **Typed or later questions could get the wrong answer.** Small local models drifted back to an earlier
  question. The prompt now names the latest question explicitly and asks for the answer only (no "Me:").
- **Behavioral mode now answers technical questions directly** instead of forcing a STAR story.
- **Faster first answer with a resume.** Starting an interview pre-reads the full prompt (resume, job
  description) in Ollama: first word 0.4 s instead of 5.4 s. The resume now comes before the interview-type
  instructions, so switching type mid-interview stays fast (0.6 s instead of 5.2 s).
- New `npm run test:features`: 37 checks of the real app (resume upload, recording, answers, popup, sessions).

## 1.2.0 (2026-11-28)

- **Main app window** to get ready: name, role, company, interview type, resume upload (PDF, Word, RTF, ODT,
  HTML, text) and job description, with a "Ready?" checklist.
- **Interview-only popup**: *Start interview* opens it; a two-click ✕ ends it; – minimizes it to a bar;
  a timer shows elapsed time.
- **Microphone only during interviews**; the mic button turns the microphone fully off mid-call.
- **Separate from ChatGPT**: show/hide defaults to ⌃Space (the ChatGPT app's quick bar uses ⌥Space).
  Overlay reads ChatGPT's and macOS's shortcut settings and warns about clashes; existing ⌥Space installs are
  moved once. Interview shortcuts are only active while an interview runs.
- **Ollama manager**: install with Homebrew, start, download, choose and delete models, with free-disk checks.
- **Sessions page** with **AI recap** (questions asked, stronger answers, what to work on).
- Answers use your name, role and company.
- Build script signs outside iCloud-synced folders.
- 30 unit/live tests + an 18-step end-to-end test of the real app.

## 1.1.0 (2026-11-28)

- App icon and menu bar icon.
- First-run setup with shortcut choice, permissions and one-click installs.
- Every shortcut customizable.
- Faster answers: Ollama model warmed at startup (first word ~0.15 s).
- Answering mid-sentence includes the last words; transcription retries instead of dropping a phrase.
- DMG build with ad-hoc signing and a one-line installer.

## 1.0.0 (2026-11-28)

- Floating panel hidden from screen share and recording, click-through, above full-screen apps.
- Answers from Ollama, Gemini / Groq / OpenRouter free tiers, or Claude.
- Local whisper.cpp or Speechmatics transcription, screenshot answers, answer styles, history,
  saved sessions, Keychain-encrypted API keys.
